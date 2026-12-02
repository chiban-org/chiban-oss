import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setHolidayObserved } from '@/features/officeClosures/changeClosures'
import { loadOfficeClosuresView } from '@/features/officeClosures/closuresView'
import { setActivePackForTest } from '@/features/packs/registry'
import type { PackHoliday, StatePack } from '@/features/packs/schema'
import { type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_PACK } from '@/test/packs/xx'
import { xxHolidays } from '@/test/packs/xx/calendar'
import type { CivilDate } from '@/types/civilDate'
import { ok } from '@/types/result'

const signal = new AbortController().signal
const TODAY = '2027-12-01' as CivilDate
const NOW = new Date('2027-12-01T12:00:00Z')

function electionObservance(year: number): PackHoliday[] {
  if (year % 2 !== 0) return []
  return [
    {
      date: `${String(year)}-11-07` as CivilDate,
      name: 'Election observance',
      citation: 'Vellmora Calendar Act 8',
      status: 'office_may_close',
      key: 'election_observance',
    },
  ]
}

const XX_WITH_ELECTION: StatePack = {
  ...XX_PACK,
  holidays: (year) => [...xxHolidays(year), ...electionObservance(year)],
}

let handle: TestDb
let world: PermitWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
  setActivePackForTest(XX_WITH_ELECTION)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('an optional holiday that falls only in next year', () => {
  it('is shown on Settings and saved when staff observe it', async () => {
    const view = await loadOfficeClosuresView(handle.db, TODAY, signal)
    expect(view.optionalHolidays.map((h) => [h.key, h.nextDate])).toEqual([
      ['lantern_day', '2028-10-14'],
      ['election_observance', '2028-11-07'],
    ])
    expect(
      await setHolidayObserved(
        handle.db,
        world.admin,
        { holidayKey: 'election_observance', observed: true },
        signal,
        NOW,
      ),
    ).toEqual(ok({ movedClocks: 0, movedDeadlines: 0 }))
    const after = await loadOfficeClosuresView(handle.db, TODAY, signal)
    expect(after.observedKeys).toEqual(['election_observance'])
  })
})
