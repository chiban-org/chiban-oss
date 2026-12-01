import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Db } from '@/db/client'
import { officeClosures } from '@/db/schema'
import { addOneOffClosure, setHolidayObserved } from '@/features/officeClosures/changeClosures'
import { setActivePackForTest } from '@/features/packs/registry'
import { type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_PACK } from '@/test/packs/xx'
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
