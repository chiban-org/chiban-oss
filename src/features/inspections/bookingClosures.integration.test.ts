import { KY_PACK } from '@packs/ky'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { officeClosures } from '@/db/schema'
import { publishConfig } from '@/features/config/publish'
import { saveDraft } from '@/features/config/store'
import { availability } from '@/features/inspections/availability'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { setHolidayBookingClosed } from '@/features/officeClosures/townLegalHolidays'
import { packById, setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { civil, type InspectionWorld, setupInspectionWorld } from '@/test/inspectionFixtures'
import type { CivilDate } from '@/types/civilDate'
import { err } from '@/types/result'

const signal = new AbortController().signal
const NOW = new Date('2027-01-04T12:00:00Z')
const LEE_DAY = '2027-01-19'
const LEE_KEY = 'ky.holiday.robert_e_lee_day'
let handle: TestDb
let w: InspectionWorld

beforeAll(async () => {
  handle = await makeTestDb()
  w = await setupInspectionWorld(handle.db)
  const saved = await saveDraft(
    handle.db,
    w.world.admin,
    {
      kind: 'inspection_settings',
      key: 'default',
      body: {
        ...KY_PACK.inspectionSettingsDefault,
        schedulingDays: [2],
        minNoticeDays: 0,
        horizonDays: 90,
      },
    },
    signal,
  )
  if (!saved.ok) throw new Error(JSON.stringify(saved.error))
  await publishConfig(handle.db, w.world.admin, saved.value.versionId, signal)
})
beforeEach(async () => {
  await handle.db.delete(officeClosures)
  setActivePackForTest(KY_PACK)
})
afterEach(() => {
  setActivePackForTest(null)
})
afterAll(async () => {
  await handle.drop()
})

async function slotDates(): Promise<string[]> {
  const rows = await availability(
    handle.db,
    { from: civil('2027-01-05'), to: civil('2027-03-31') },
    civil('2027-01-04'),
    signal,
  )
  return rows.map((row) => row.date)
}

const DAYS_2027: CivilDate[] = Array.from({ length: 365 }, (_, i) => {
  const date = new Date(Date.UTC(2027, 0, 1 + i))
  return date.toISOString().slice(0, 10) as CivilDate
})

describe('inspection booking and closures', () => {
  it('keeps NH and Maine booking closures equal to their holidays', async () => {
    for (const id of ['nh', 'me'] as const) {
      setActivePackForTest(packById(id))
      const { current } = await loadTownCalendar(handle.db, signal)
      for (const day of DAYS_2027)
        expect(current.closedForBooking(day)).toBe(current.isHoliday(day))
    }
  })

  it('offers inspection slots on a legal holiday the town did not mark closed', async () => {
    expect(await slotDates()).toContain(LEE_DAY)
    const marked = await setHolidayBookingClosed(
      handle.db,
      w.world.admin,
      { holidayKey: LEE_KEY, closed: true },
      signal,
      NOW,
    )
    expect(marked.ok).toBe(true)
    expect(await slotDates()).not.toContain(LEE_DAY)
    await setHolidayBookingClosed(
      handle.db,
      w.world.admin,
      { holidayKey: LEE_KEY, closed: false },
      signal,
      NOW,
    )
    expect(await slotDates()).toContain(LEE_DAY)
  })

  it('closes booking on a one-off closure as today', async () => {
    await handle.db.insert(officeClosures).values({
      kind: 'one_off',
      closedOn: '2027-03-09',
      reason: 'Water main',
      addedOn: '2027-01-04',
      addedBy: w.world.admin.userId,
    })
    expect(await slotDates()).not.toContain('2027-03-09')
    expect(await slotDates()).toContain('2027-03-16')
  })

  it('refuses a key that is not a legal holiday', async () => {
    expect(
      await setHolidayBookingClosed(
        handle.db,
        w.world.admin,
        { holidayKey: 'ky.holiday.unknown', closed: true },
        signal,
        NOW,
      ),
    ).toEqual(err('not_a_legal_holiday'))
    setActivePackForTest(packById('nh'))
    expect(
      await setHolidayBookingClosed(
        handle.db,
        w.world.admin,
        { holidayKey: LEE_KEY, closed: true },
        signal,
        NOW,
      ),
    ).toEqual(err('no_legal_holidays'))
  })
})
