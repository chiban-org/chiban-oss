import { nhLegalHolidays } from '@packs/nh/holidays'
import { describe, expect, it } from 'vitest'
import { type ClockType, computeDue } from '@/features/clocks/computeDue'
import { describeCounting } from '@/features/clocks/describeCounting'
import { makeHolidayCalendar } from '@/features/clocks/holidayCalendar'
import { packById } from '@/features/packs/registry'
import type { CivilDate } from '@/types/civilDate'

const holidays = makeHolidayCalendar((y) => nhLegalHolidays(y))
const policy = packById('nh').counting
const CLOCK_TYPES: ClockType[] = ['action_due', 'filing_window', 'notice_lead', 'exercise_by']

describe('computeDue before', () => {
  it.each(
    CLOCK_TYPES,
  )('a before-direction %s deadline on a Saturday does not move', (clockType) => {
    const result = computeDue({
      start: '2027-06-26' as CivilDate,
      length: { unit: 'days', value: 21 },
      direction: 'before',
      clockType,
      holidays,
      policy,
    })
    expect(result).toEqual({ due: '2027-06-05', rolledFrom: null })
  })

  it('a before-direction deadline on a legal holiday does not move', () => {
    const result = computeDue({
      start: '2027-07-14' as CivilDate,
      length: { unit: 'days', value: 10 },
      direction: 'before',
      clockType: 'filing_window',
      holidays,
      policy,
    })
    expect(result).toEqual({ due: '2027-07-04', rolledFrom: null })
  })

  it('the wording of a before-direction filing window says it does not move', () => {
    const input = {
      start: '2027-06-26' as CivilDate,
      length: { unit: 'days' as const, value: 21 },
      direction: 'before' as const,
      clockType: 'filing_window' as const,
      holidays,
      policy,
    }
    const text = describeCounting(input, computeDue(input))
    expect(text).not.toContain('next business day')
    expect(text).toContain('Does not move for weekends or holidays.')
  })
})
