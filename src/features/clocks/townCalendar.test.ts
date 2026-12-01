import { describe, expect, it } from 'vitest'
import { makeHolidayCalendar } from '@/features/clocks/holidayCalendar'
import { buildTownCalendar } from '@/features/clocks/townCalendar'
import { packById } from '@/features/packs/registry'
import { XX_PACK } from '@/test/packs/xx'
import { addDays, type CivilDate } from '@/types/civilDate'

function everyDay(from: string, to: string): CivilDate[] {
  const days: CivilDate[] = []
  for (let day = from as CivilDate; day <= to; day = addDays(day, 1)) days.push(day)
  return days
}

describe('buildTownCalendar', () => {
  it.each([
    'nh',
    'me',
  ])('with no records, %s closes exactly its pack holidays on every day 2026-2029', (id) => {
    const pack = packById(id)
    const town = buildTownCalendar(pack, [])
    const legal = makeHolidayCalendar((year) => pack.holidays(year))
    const differ = everyDay('2026-01-01', '2029-12-31').filter(
      (day) =>
        town.asOf(day).isHoliday(day) !== legal.isHoliday(day) ||
        town.current.isHoliday(day) !== legal.isHoliday(day),
    )
    expect(differ).toEqual([])
  })

  it('an optional holiday is open until the town observes it', () => {
    expect(buildTownCalendar(XX_PACK, []).current.isHoliday('2027-10-14' as CivilDate)).toBe(false)
    const observed = buildTownCalendar(XX_PACK, [
      { kind: 'observed_holiday', holidayKey: 'lantern_day', removedOn: null },
    ])
    expect(observed.current.isHoliday('2027-10-14' as CivilDate)).toBe(true)
    expect(observed.asOf('2027-01-01' as CivilDate).holidayName('2027-10-14' as CivilDate)).toBe(
      'Lantern Day',
    )
  })

  it('a one-off closure closes its day and is named for its reason', () => {
    const cal = buildTownCalendar(XX_PACK, [
      { kind: 'one_off', closedOn: '2027-12-08' as CivilDate, reason: 'Snow', removedOn: null },
    ])
    expect(cal.current.isHoliday('2027-12-08' as CivilDate)).toBe(true)
    expect(cal.current.holidayName('2027-12-08' as CivilDate)).toBe('Office closed: Snow')
  })

  it('a removal applies only to periods that start after the removal day', () => {
    const cal = buildTownCalendar(XX_PACK, [
      {
        kind: 'one_off',
        closedOn: '2027-12-08' as CivilDate,
        reason: 'Snow',
        removedOn: '2027-12-01' as CivilDate,
      },
    ])
    expect(cal.asOf('2027-11-30' as CivilDate).isHoliday('2027-12-08' as CivilDate)).toBe(true)
    expect(cal.asOf('2027-12-01' as CivilDate).isHoliday('2027-12-08' as CivilDate)).toBe(true)
    expect(cal.asOf('2027-12-02' as CivilDate).isHoliday('2027-12-08' as CivilDate)).toBe(false)
    expect(cal.current.isHoliday('2027-12-08' as CivilDate)).toBe(false)
  })

  it('carries the pack policy', () => {
    expect(buildTownCalendar(XX_PACK, []).policy).toBe(XX_PACK.counting)
  })
})
