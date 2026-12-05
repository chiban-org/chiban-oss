import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clockAdjustments, clocks } from '@/db/schema'
import { adjustClock } from '@/features/clocks/adjustClock'
import { markClockMet } from '@/features/clocks/startClocks'
import { addOneOffClosure } from '@/features/officeClosures/changeClosures'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled } from '@/test/lockWait'
import { pausedAfterFirstRead } from '@/test/pausedRead'
import type { CivilDate } from '@/types/civilDate'
import { err } from '@/types/result'

const signal = new AbortController().signal
let handle: TestDb
let world: PermitWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
})
afterEach(async () => {
  await handle.drop()
})

async function openRecordsClock(): Promise<string> {
  const { applicationId } = await makeApplication(handle.db, world)
  const [inserted] = await handle.db
    .insert(clocks)
    .values({
      applicationId,
      caseKind: 'application',
      caseId: applicationId,
      ruleKey: 'nh.rtk.response',
      ruleVersion: 1,
      packVersion: '1',
      startEvent: 'records_request_received',
      startDate: '2027-07-01',
      lengthUnit: 'business_days',
      lengthValue: 5,
      countingMethod: 'stored',
      computedDue: '2027-07-09',
      currentDue: '2027-07-09',
      source: 'pack_rule',
    })
    .returning({ id: clocks.id })
  return inserted?.id ?? ''
}

describe('a clock adjusted while a closure moves it', () => {
  it('adds the adjustment to the moved due', async () => {
    const clockId = await openRecordsClock()
    const closure: { running: Promise<unknown> } = { running: Promise.resolve() }
    const adjusted = await adjustClock(
      pausedAfterFirstRead(handle.db, clocks, async () => {
        closure.running = addOneOffClosure(
          handle.db,
          world.admin,
          { closedOn: '2027-07-06' as CivilDate, reason: 'Snow' },
          signal,
          new Date('2027-07-02T12:00:00Z'),
        )
        await blockedOrSettled(handle.db, closure.running)
      }),
      world.admin,
      {
        clockId,
        kind: 'statutory_exception',
        days: 5,
        reason: 'Court order',
        legalAuthority: { citation: 'Order 12', explanation: 'Extended by order' },
      },
      signal,
    )
    await closure.running
    expect(adjusted).toEqual({ ok: true, value: { newDue: '2027-07-17' } })
    const [row] = await handle.db.select().from(clocks).where(eq(clocks.id, clockId))
    expect({ computedDue: row?.computedDue, currentDue: row?.currentDue }).toEqual({
      computedDue: '2027-07-12',
      currentDue: '2027-07-17',
    })
  })
})

describe('a clock met between the adjustment check and its transaction', () => {
  it('is refused as not open and left unchanged', async () => {
    const clockId = await openRecordsClock()
    const [opened] = await handle.db.select().from(clocks).where(eq(clocks.id, clockId))
    const adjusted = await adjustClock(
      pausedAfterFirstRead(handle.db, clocks, async () => {
        await handle.db.transaction((tx) =>
          markClockMet(
            tx,
            opened?.applicationId ?? '',
            'nh.rtk.response',
            '2027-07-02' as CivilDate,
            signal,
          ),
        )
      }),
      world.admin,
      {
        clockId,
        kind: 'statutory_exception',
        days: 5,
        reason: 'Court order',
        legalAuthority: { citation: 'Order 12', explanation: 'Extended by order' },
      },
      signal,
    )
    expect(adjusted).toEqual(err('clock_not_open'))
    const [row] = await handle.db.select().from(clocks).where(eq(clocks.id, clockId))
    expect({ status: row?.status, metOn: row?.metOn, currentDue: row?.currentDue }).toEqual({
      status: 'met',
      metOn: '2027-07-02',
      currentDue: '2027-07-09',
    })
    expect(await handle.db.select().from(clockAdjustments)).toHaveLength(0)
  })
})
