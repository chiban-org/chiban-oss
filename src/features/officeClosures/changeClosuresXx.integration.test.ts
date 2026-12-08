import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { auditLog, clocks } from '@/db/schema'
import { createClock } from '@/features/clocks/startClocks'
import { addOneOffClosure, setHolidayObserved } from '@/features/officeClosures/changeClosures'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_PACK } from '@/test/packs/xx'
import type { CivilDate } from '@/types/civilDate'
import { err, ok } from '@/types/result'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const at = (day: string) => new Date(`${day}T12:00:00Z`)
let handle: TestDb
let world: PermitWorld
let xxApplicationId = ''

async function auditActions(): Promise<string[]> {
  const rows = await handle.db.select().from(auditLog)
  return rows.map((row) => row.action)
}

describe('changing closures in the xx pack', () => {
  beforeAll(() => {
    setActivePackForTest(XX_PACK)
  })
  afterAll(() => {
    setActivePackForTest(null)
  })
  beforeEach(async () => {
    setActivePackForTest(null)
    handle = await makeTestDb()
    world = await setupPermitWorld(handle.db)
    xxApplicationId = (await makeApplication(handle.db, world)).applicationId
    setActivePackForTest(XX_PACK)
  })
  afterEach(async () => {
    await handle.drop()
  })

  async function startedClock(ruleKey: string, onDate: string): Promise<string> {
    const applicationId = xxApplicationId
    const pack = loadPack()
    const rule = ruleByKey(pack, ruleKey)
    if (rule.kind !== 'clock') throw new Error('not a clock')
    return await handle.db.transaction((tx) =>
      createClock(
        tx,
        {
          owner: { kind: 'application', id: applicationId },
          rule,
          facts: { classification: null, dwellingUnits: null, afterTheFact: false },
          event: rule.startEvent,
          onDate: d(onDate),
          pack,
        },
        signal,
      ),
    )
  }

  async function currentDueOf(id: string): Promise<string | null | undefined> {
    const [row] = await handle.db.select().from(clocks).where(eq(clocks.id, id))
    return row?.currentDue
  }

  it('observing Lantern Day moves an xx.bp.decision clock started 2027-09-23 from 2027-10-14 to 2027-10-15', async () => {
    const clockId = await startedClock('xx.bp.decision', '2027-09-23')
    expect(await currentDueOf(clockId)).toBe('2027-10-14')
    expect(
      await setHolidayObserved(
        handle.db,
        world.admin,
        { holidayKey: 'lantern_day', observed: true },
        signal,
        at('2027-10-01'),
      ),
    ).toEqual(ok({ movedClocks: 1, movedDeadlines: 0 }))
    expect(await currentDueOf(clockId)).toBe('2027-10-15')
    expect(await auditActions()).toContain('office_holiday.observed')
  })

  it('observing it twice is a no-op and not observing it moves nothing', async () => {
    const clockId = await startedClock('xx.bp.decision', '2027-09-23')
    const observe = (observed: boolean) =>
      setHolidayObserved(
        handle.db,
        world.admin,
        { holidayKey: 'lantern_day', observed },
        signal,
        at('2027-10-01'),
      )
    await observe(true)
    expect(await observe(true)).toEqual(ok({ movedClocks: 0, movedDeadlines: 0 }))
    expect(await observe(false)).toEqual(ok({ movedClocks: 0, movedDeadlines: 0 }))
    expect(await observe(false)).toEqual(ok({ movedClocks: 0, movedDeadlines: 0 }))
    expect(await currentDueOf(clockId)).toBe('2027-10-15')
    expect(await auditActions()).toContain('office_holiday.not_observed')
  })

  it('refuses a one-off closure on the date of an observed holiday with already_closed', async () => {
    await setHolidayObserved(
      handle.db,
      world.admin,
      { holidayKey: 'lantern_day', observed: true },
      signal,
      at('2027-10-01'),
    )
    expect(
      await addOneOffClosure(
        handle.db,
        world.admin,
        { closedOn: d('2027-10-14'), reason: 'Lantern parade' },
        signal,
        at('2027-10-01'),
      ),
    ).toEqual(err('already_closed'))
  })
})
