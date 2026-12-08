import { describe, expect, it } from 'vitest'
import { makeHolidayCalendar } from '@/features/clocks/holidayCalendar'
import { localToUtc } from '@/features/inspections/zonedTime'
import { hoursDue, startMoment, timeOfDay } from '@/features/lifecycle/clocks/startMoment'
import { XX_COUNTING, xxHolidays } from '@/test/packs/xx/calendar'
import type { CivilDate } from '@/types/civilDate'

const d = (s: string) => s as CivilDate
const TZ = 'America/New_York'
const xxCalendar = makeHolidayCalendar(xxHolidays)
const town = (at: string) => {
  const [date = '', time = ''] = at.split('T')
  const [h = 0, m = 0] = time.split(':').map(Number)
  return localToUtc(d(date), h * 60 + m, TZ)
}
const CUTOFF_17 = { cutoff: { minute: 17 * 60 } }
const MAIL_3 = {
  deliveryOffset: { field: 'sent_by', unit: 'days', days: { mail: 3, hand: 0 } },
} as const

describe('startMoment', () => {
  it('counts a filing after the cutoff from the next open day', () =>
    expect(
      startMoment(
        { at: town('2027-01-15T17:30'), on: d('2027-01-15'), method: null },
        CUTOFF_17,
        TZ,
        XX_COUNTING,
        xxCalendar,
      ).startDate,
    ).toBe('2027-01-18'))
  it('keeps a filing before the cutoff on its day', () =>
    expect(
      startMoment(
        { at: town('2027-01-15T16:59'), on: d('2027-01-15'), method: null },
        CUTOFF_17,
        TZ,
        XX_COUNTING,
        xxCalendar,
      ).startDate,
    ).toBe('2027-01-15'))
  it('moves a mailed notice by its offset', () =>
    expect(
      startMoment(
        { at: null, on: d('2027-02-01'), method: 'mail' },
        MAIL_3,
        TZ,
        XX_COUNTING,
        xxCalendar,
      ).startDate,
    ).toBe('2027-02-04'))
  it('keeps the start instant of an hours clock', () => {
    const at = town('2027-01-15T16:00')
    expect(
      startMoment(
        { at, on: d('2027-01-15'), method: null },
        { length: { unit: 'hours', value: 48 } },
        TZ,
        XX_COUNTING,
        xxCalendar,
      ),
    ).toEqual({ startDate: '2027-01-15', startAt: at })
  })
})

describe('hoursDue', () => {
  it('counts an hourly notice lead back from the hearing instant', () =>
    expect(
      hoursDue({ at: town('2027-01-15T10:00'), on: d('2027-01-15') }, 48, TZ, 'before'),
    ).toEqual({
      startAt: town('2027-01-15T10:00'),
      dueAt: town('2027-01-13T10:00'),
      due: '2027-01-13',
    }))
  it('counts forward after the start instant', () =>
    expect(
      hoursDue({ at: town('2027-01-15T10:00'), on: d('2027-01-15') }, 48, TZ, 'after').due,
    ).toBe('2027-01-17'))
})

describe('timeOfDay', () => {
  it('reads a 24-hour time as minutes', () => expect(timeOfDay('17:30')).toBe(1050))
  it('refuses a malformed time', () => {
    expect(timeOfDay('5:30 pm')).toBeNull()
    expect(timeOfDay('24:00')).toBeNull()
  })
})
