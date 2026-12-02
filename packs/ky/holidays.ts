import { addDays, type CivilDate, compareCivil, dayOfWeek } from '@/types/civilDate'
import { KY_STATUTE_IDS, krs } from './urls'

export const KY_HOLIDAY_CITATION = 'KRS 2.110(1)'
export const KY_HOLIDAY_URL = krs(KY_STATUTE_IDS.krs2110)
export const KY_THANKSGIVING_NAME = 'Thanksgiving Day (appointed by the President)'

export interface KyHoliday {
  key: string
  date: CivilDate
  name: string
  citation: typeof KY_HOLIDAY_CITATION
  status: 'legal_holiday'
}

function civil(year: number, month: number, day: number): CivilDate {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` as CivilDate
}

function nthWeekday(year: number, month: number, weekday: number, n: number): CivilDate {
  const first = civil(year, month, 1)
  const offset = (weekday - dayOfWeek(first) + 7) % 7
  return addDays(first, offset + (n - 1) * 7)
}

function lastWeekday(year: number, month: number, weekday: number): CivilDate {
  const firstOfNext = month === 12 ? civil(year + 1, 1, 1) : civil(year, month + 1, 1)
  const end = addDays(firstOfNext, -1)
  return addDays(end, -((dayOfWeek(end) - weekday + 7) % 7))
}

const MONDAY = 1
const THURSDAY = 4

export function kyLegalHolidays(year: number): KyHoliday[] {
  const base: { key: string; date: CivilDate; name: string }[] = [
    { key: 'ky.holiday.new_years_day', date: civil(year, 1, 1), name: "New Year's Day" },
    {
      key: 'ky.holiday.martin_luther_king_day',
      date: nthWeekday(year, 1, MONDAY, 3),
      name: 'Birthday of Martin Luther King, Jr.',
    },
    { key: 'ky.holiday.robert_e_lee_day', date: civil(year, 1, 19), name: 'Robert E. Lee Day' },
    {
      key: 'ky.holiday.franklin_d_roosevelt_day',
      date: civil(year, 1, 30),
      name: 'Franklin D. Roosevelt Day',
    },
    { key: 'ky.holiday.lincolns_birthday', date: civil(year, 2, 12), name: "Lincoln's Birthday" },
    {
      key: 'ky.holiday.washingtons_birthday',
      date: nthWeekday(year, 2, MONDAY, 3),
      name: "Washington's Birthday",
    },
    { key: 'ky.holiday.memorial_day', date: lastWeekday(year, 5, MONDAY), name: 'Memorial Day' },
    {
      key: 'ky.holiday.confederate_memorial_day',
      date: civil(year, 6, 3),
      name: 'Confederate Memorial Day and Jefferson Davis Day',
    },
    { key: 'ky.holiday.independence_day', date: civil(year, 7, 4), name: 'Independence Day' },
    { key: 'ky.holiday.labor_day', date: nthWeekday(year, 9, MONDAY, 1), name: 'Labor Day' },
    { key: 'ky.holiday.columbus_day', date: nthWeekday(year, 10, MONDAY, 2), name: 'Columbus Day' },
    { key: 'ky.holiday.veterans_day', date: civil(year, 11, 11), name: 'Veterans Day' },
    {
      key: 'ky.holiday.thanksgiving_day',
      date: nthWeekday(year, 11, THURSDAY, 4),
      name: KY_THANKSGIVING_NAME,
    },
    { key: 'ky.holiday.christmas_day', date: civil(year, 12, 25), name: 'Christmas Day' },
  ]
  return base
    .map((h): KyHoliday => ({ ...h, citation: KY_HOLIDAY_CITATION, status: 'legal_holiday' }))
    .sort((a, b) => compareCivil(a.date, b.date))
}
