import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { auditLog, clocks, officeClosures } from '@/db/schema'
import { markClockMet } from '@/features/clocks/startClocks'
import { addOneOffClosure } from '@/features/officeClosures/changeClosures'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { moveOpenClocks } from '@/features/officeClosures/moveOpenClocks'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import type { CivilDate } from '@/types/civilDate'
import { ok } from '@/types/result'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const systemActor = { kind: 'system', job: 'office-closure' } as const
let handle: TestDb
let world: PermitWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
})
afterEach(async () => {
  await handle.drop()
})

const rtk = {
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
} as const

async function insertClock(
  values: Partial<typeof clocks.$inferInsert> & { applicationId: string },
) {
  const [row] = await handle.db
    .insert(clocks)
    .values({ ...rtk, caseKind: 'application', caseId: values.applicationId, ...values })
    .returning({ id: clocks.id })
  return row?.id ?? ''
}

async function currentDueOf(id: string): Promise<string | null | undefined> {
  const [row] = await handle.db.select().from(clocks).where(eq(clocks.id, id))
  return row?.currentDue
}

async function auditCount(action: string): Promise<number> {
  const rows = await handle.db.select().from(auditLog).where(eq(auditLog.action, action))
  return rows.length
}

describe('moveOpenClocks', () => {
  it('moves only the open clocks that the new closure pushes later', async () => {
    const { applicationId } = await makeApplication(handle.db, world)
    const runningRtkId = await insertClock({ applicationId, status: 'running' })
    const lapsedRtkId = await insertClock({ applicationId, status: 'lapsed' })
    const meetingBoundId = await insertClock({
      applicationId,
      ruleKey: 'nh.pb.completeness',
      startEvent: 'application_received',
      startDate: '2027-07-01',
      lengthUnit: 'days',
      lengthValue: 30,
      computedDue: '2027-07-09',
      currentDue: '2027-07-09',
      status: 'running',
    })
    await insertClock({
      applicationId,
      ruleKey: 'nh.appeal.zba_rehearing',
      startEvent: 'board_vote',
      startDate: '2027-01-06',
      lengthUnit: 'days',
      lengthValue: 30,
      computedDue: '2027-02-05',
      currentDue: '2027-02-05',
      status: 'running',
    })
    const before = await loadTownCalendar(handle.db, signal)
    await handle.db.insert(officeClosures).values({
      kind: 'one_off',
      closedOn: '2027-07-07',
      reason: 'Storm',
      addedOn: '2027-07-02',
      addedBy: world.staff.userId,
    })
    const meetingBoundBefore = await currentDueOf(meetingBoundId)
    const moved = await handle.db.transaction(
      async (tx) =>
        await moveOpenClocks(
          tx,
          systemActor,
          { before, after: await loadTownCalendar(tx, signal) },
          d('2027-07-02'),
          signal,
          d('2027-07-07'),
        ),
    )
    expect(moved).toEqual([runningRtkId])
    expect(await currentDueOf(runningRtkId)).toBe('2027-07-12')
    expect(await currentDueOf(lapsedRtkId)).toBe('2027-07-09')
    expect(await currentDueOf(meetingBoundId)).toBe(meetingBoundBefore)
    expect(await auditCount('clock.office_closure')).toBe(1)
    const [audit] = await handle.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, 'clock.office_closure'))
    expect(audit?.after).toMatchObject({ closedOn: '2027-07-07', currentDue: '2027-07-12' })
  })
})

describe('a clock met while a closure is being added', () => {
  it('stays met with its met date and its due', async () => {
    const { applicationId } = await makeApplication(handle.db, world)
    const id = await insertClock({ applicationId })
    const met = await holdOpen(handle.db, (tx) =>
      markClockMet(tx, applicationId, 'nh.rtk.response', d('2027-07-02'), signal),
    )
    const closure = addOneOffClosure(
      handle.db,
      world.admin,
      { closedOn: d('2027-07-06'), reason: 'Snow' },
      signal,
      new Date('2027-07-02T12:00:00Z'),
    )
    const waited = await blockedOrSettled(handle.db, closure)
    await met.commit()
    expect(await closure).toEqual(ok({ movedClocks: 0, movedDeadlines: 0 }))
    const [row] = await handle.db.select().from(clocks).where(eq(clocks.id, id))
    expect({ status: row?.status, metOn: row?.metOn, currentDue: row?.currentDue }).toEqual({
      status: 'met',
      metOn: '2027-07-02',
      currentDue: '2027-07-09',
    })
    expect(waited).toBe('blocked')
  })
})
