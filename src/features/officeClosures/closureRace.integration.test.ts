import { and, eq, inArray } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Db } from '@/db/client'
import { clocks, officeClosures, rtkRequests } from '@/db/schema'
import { addOneOffClosure, setHolidayObserved } from '@/features/officeClosures/changeClosures'
import { setActivePackForTest } from '@/features/packs/registry'
import { logRequest } from '@/features/rtk/requests'
import { recordFirstResponse } from '@/features/rtk/responses'
import { type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled, heldBeforeCommit } from '@/test/lockWait'
import { makeTestStore } from '@/test/objectStore'
import { XX_PACK } from '@/test/packs/xx'
import { staffActor } from '@/test/parcels'
import { pausedAfterFirstRead } from '@/test/pausedRead'
import type { CivilDate } from '@/types/civilDate'
import { err, ok } from '@/types/result'

const signal = new AbortController().signal
const at = (day: string) => new Date(`${day}T12:00:00Z`)
let handle: TestDb
let world: PermitWorld

function racedAfterFirstClosureRead(db: Db, rival: () => Promise<unknown>): Db {
  let raced = false
  return new Proxy(db, {
    get(target, prop, receiver) {
      if (prop !== 'transaction') return Reflect.get(target, prop, receiver) as unknown
      return (fn: (tx: unknown) => Promise<unknown>) =>
        target.transaction((tx) =>
          fn(
            new Proxy(tx, {
              get(txTarget, txProp, txReceiver) {
                if (txProp !== 'select') return Reflect.get(txTarget, txProp, txReceiver) as unknown
                return (...args: unknown[]) => {
                  const query = (txTarget.select as (...a: unknown[]) => never)(...args) as {
                    from: (table: unknown) => { where: (w: unknown) => Promise<unknown> }
                  }
                  return {
                    from: (table: unknown) => {
                      const from = query.from(table)
                      if (table !== officeClosures || raced) return from
                      return {
                        where: async (w: unknown) => {
                          const rows = await from.where(w)
                          raced = true
                          await rival()
                          return rows
                        },
                      }
                    },
                  }
                }
              },
            }),
          ),
        )
    },
  })
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a rival closure written between the check and the insert', () => {
  it('turns the day clash into already_closed and keeps the rival row', async () => {
    const rival = () =>
      handle.db.insert(officeClosures).values({
        kind: 'one_off',
        closedOn: '2027-07-07',
        reason: 'Rival',
        addedOn: '2027-07-02',
        addedBy: world.admin.userId,
      })
    expect(
      await addOneOffClosure(
        racedAfterFirstClosureRead(handle.db, rival),
        world.admin,
        { closedOn: '2027-07-07' as CivilDate, reason: 'Snow' },
        signal,
        at('2027-07-02'),
      ),
    ).toEqual(err('already_closed'))
    const rows = await handle.db.select().from(officeClosures)
    expect(rows.map((r) => r.reason)).toEqual(['Rival'])
  })

  it('turns the holiday clash into an unchanged ok', async () => {
    setActivePackForTest(XX_PACK)
    const rival = () =>
      handle.db.insert(officeClosures).values({
        kind: 'observed_holiday',
        holidayKey: 'lantern_day',
        addedOn: '2027-10-01',
        addedBy: world.admin.userId,
      })
    expect(
      await setHolidayObserved(
        racedAfterFirstClosureRead(handle.db, rival),
        world.admin,
        { holidayKey: 'lantern_day', observed: true },
        signal,
        at('2027-10-01'),
      ),
    ).toEqual(ok({ movedClocks: 0, movedDeadlines: 0 }))
    expect(await handle.db.select().from(officeClosures)).toHaveLength(1)
  })
})

async function loggedOnFirstOfJuly(): Promise<string> {
  const custodian = await staffActor(handle.db, 'records_custodian')
  const logged = await logRequest(
    handle.db,
    custodian,
    { receivedOn: '2027-07-01', receivedVia: 'email', description: 'Minutes' },
    signal,
    at('2027-07-02'),
  )
  if (!logged.ok) throw new Error(logged.error)
  return logged.value.requestId
}

async function openDueOf(requestId: string): Promise<string | null | undefined> {
  const [clock] = await handle.db
    .select()
    .from(clocks)
    .where(
      and(
        eq(clocks.caseKind, 'records_request'),
        eq(clocks.caseId, requestId),
        inArray(clocks.status, ['running', 'overdue']),
      ),
    )
  return clock?.currentDue
}

describe('two closures on different days added at once', () => {
  it('waits for the first and moves a records deadline past both', async () => {
    const requestId = await loggedOnFirstOfJuly()
    const second: { running: Promise<unknown> } = { running: Promise.resolve() }
    const waited: { outcome: string } = { outcome: '' }
    const first = await addOneOffClosure(
      pausedAfterFirstRead(handle.db, clocks, async () => {
        second.running = addOneOffClosure(
          handle.db,
          world.admin,
          { closedOn: '2027-07-07' as CivilDate, reason: 'Storm' },
          signal,
          at('2027-07-02'),
        )
        waited.outcome = await blockedOrSettled(handle.db, second.running)
      }),
      world.admin,
      { closedOn: '2027-07-06' as CivilDate, reason: 'Snow' },
      signal,
      at('2027-07-02'),
    )
    expect(first.ok).toBe(true)
    expect(await second.running).toEqual(ok({ movedClocks: 1, movedDeadlines: 0 }))
    expect(await openDueOf(requestId)).toBe('2027-07-13')
    expect(waited.outcome).toBe('blocked')
  })
})

describe('a time statement recorded while a closure is being added', () => {
  it('keeps the stated date as the open due', async () => {
    const requestId = await loggedOnFirstOfJuly()
    const custodian = await staffActor(handle.db, 'records_custodian')
    const { store } = await makeTestStore()
    const gate = heldBeforeCommit(handle.db)
    const statement = recordFirstResponse(
      gate.db,
      store,
      custodian,
      {
        requestId,
        kind: 'time_statement',
        respondedOn: '2027-07-02',
        timeStatement: {
          statedDate: '2027-07-30',
          delayReason: 'Counsel review.',
          costEstimate: [],
        },
      },
      signal,
      at('2027-07-02'),
    )
    await Promise.race([gate.written, statement])
    const closure = addOneOffClosure(
      handle.db,
      world.admin,
      { closedOn: '2027-07-06' as CivilDate, reason: 'Snow' },
      signal,
      at('2027-07-02'),
    )
    const waited = await blockedOrSettled(handle.db, closure)
    gate.commit()
    expect((await statement).ok).toBe(true)
    expect(await closure).toEqual(ok({ movedClocks: 0, movedDeadlines: 0 }))
    expect(await openDueOf(requestId)).toBe('2027-07-30')
    expect(waited).toBe('blocked')
  })
})
