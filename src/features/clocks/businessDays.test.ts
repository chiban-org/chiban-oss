import { nhLegalHolidays } from '@packs/nh/holidays'
import { describe, expect, it } from 'vitest'
import { computeDue } from '@/features/clocks/computeDue'
import { makeHolidayCalendar } from '@/features/clocks/holidayCalendar'
import { packById } from '@/features/packs/registry'
import type { CivilDate } from '@/types/civilDate'

const holidays = makeHolidayCalendar((y) => nhLegalHolidays(y))
const policy = packById('nh').counting
const d = (s: string) => s as CivilDate

function businessDays(start: string, value: number) {
  return computeDue({
    start: d(start),
    length: { unit: 'business_days', value },
    direction: 'after',
    clockType: 'action_due',
    holidays,
    policy,
  })
}

describe('business-day counting', () => {
  it('five business days from 2027-07-01 is 2027-07-09', () => {
    expect(businessDays('2027-07-01', 5)).toEqual({ due: '2027-07-09', rolledFrom: null })
  })

  it('five business days from 2027-03-10 is 2027-03-17', () => {
    expect(businessDays('2027-03-10', 5).due).toBe('2027-03-17')
  })
})
