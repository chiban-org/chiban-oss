import { nhLegalHolidays } from '@packs/nh/holidays'
import { describe, expect, it } from 'vitest'
import { computeDue } from '@/features/clocks/computeDue'
import { describeCounting } from '@/features/clocks/describeCounting'
import { makeHolidayCalendar } from '@/features/clocks/holidayCalendar'
import { packById } from '@/features/packs/registry'
import type { CivilDate } from '@/types/civilDate'

const holidays = makeHolidayCalendar((y) => nhLegalHolidays(y))
const policy = packById('nh').counting
const d = (s: string) => s as CivilDate
const days = (value: number) => ({ unit: 'days' as const, value })

function action(start: string, length: number) {
  return computeDue({
    start: d(start),
    length: days(length),
    direction: 'after',
    clockType: 'action_due',
    holidays,
    policy,
  })
}

describe('computeDue', () => {
  it('action due 30 days from 2027-03-01 is 2027-03-31', () => {
    expect(action('2027-03-01', 30).due).toBe('2027-03-31')
  })

  it('action due 60 days from 2027-03-01 is 2027-04-30', () => {
    expect(action('2027-03-01', 60).due).toBe('2027-04-30')
  })

  it('action deadline never rolls', () => {
    expect(action('2027-03-04', 30)).toEqual({ due: '2027-04-03', rolledFrom: null })
  })

  it('filing roll skips Saturday', () => {
    const r = computeDue({
      start: d('2027-03-04'),
      length: days(30),
      direction: 'after',
      clockType: 'filing_window',
      holidays,
      policy,
    })
    expect(r).toEqual({ due: '2027-04-05', rolledFrom: '2027-04-03' })
  })

  it('filing roll skips Sunday then observed Monday', () => {
    const r = computeDue({
      start: d('2027-06-04'),
      length: days(30),
      direction: 'after',
      clockType: 'filing_window',
      holidays,
      policy,
    })
    expect(r).toEqual({ due: '2027-07-06', rolledFrom: '2027-07-04' })
  })

  it('filing roll over Saturday Christmas lands Monday', () => {
    const r = computeDue({
      start: d('2027-11-25'),
      length: days(30),
      direction: 'after',
      clockType: 'filing_window',
      holidays,
      policy,
    })
    expect(r.due).toBe('2027-12-27')
  })

  it('filing roll over election day', () => {
    const r = computeDue({
      start: d('2026-10-04'),
      length: days(30),
      direction: 'after',
      clockType: 'filing_window',
      holidays,
      policy,
    })
    expect(r).toEqual({ due: '2026-11-04', rolledFrom: '2026-11-03' })
  })

  it('exercise by one year', () => {
    const r = computeDue({
      start: d('2027-03-15'),
      length: { unit: 'months', value: 12 },
      direction: 'after',
      clockType: 'exercise_by',
      holidays,
      policy,
    })
    expect(r.due).toBe('2028-03-15')
  })

  it('notice lead 10 days before 2027-05-20 is 2027-05-10', () => {
    const r = computeDue({
      start: d('2027-05-20'),
      length: days(10),
      direction: 'before',
      clockType: 'notice_lead',
      holidays,
      policy,
    })
    expect(r.due).toBe('2027-05-10')
  })
})

describe('describeCounting', () => {
  it('description of a filing window mentions next business day', () => {
    const input = {
      start: d('2027-03-04'),
      length: days(30),
      direction: 'after' as const,
      clockType: 'filing_window' as const,
      holidays,
      policy,
    }
    const text = describeCounting(input, computeDue(input))
    expect(text).toContain('30 calendar days after 2027-03-04')
    expect(text).toContain('RSA 21:35 I')
    expect(text).toContain('next business day (RSA 21:35 II)')
  })

  it('description of an action deadline says it does not move', () => {
    const input = {
      start: d('2027-03-04'),
      length: days(30),
      direction: 'after' as const,
      clockType: 'action_due' as const,
      holidays,
      policy,
    }
    expect(describeCounting(input, computeDue(input))).toContain(
      'Does not move for weekends or holidays.',
    )
  })
})

describe('right-to-know business days', () => {
  const business = (start: string, value = 5) =>
    computeDue({
      start: d(start),
      length: { unit: 'business_days', value },
      direction: 'after',
      clockType: 'action_due',
      holidays,
      policy,
    })

  it('request on 2027-07-02 is due 2027-07-12', () => {
    expect(business('2027-07-02').due).toBe('2027-07-12')
  })

  it('business days from Saturday 2027-07-03 are due 2027-07-12', () => {
    expect(business('2027-07-03').due).toBe('2027-07-12')
  })

  it('five business days from Wednesday 2027-11-10 skip Veterans Day and end 2027-11-18', () => {
    expect(business('2027-11-10').due).toBe('2027-11-18')
  })

  it('business-day due never reports rolledFrom', () => {
    expect(business('2027-07-02').rolledFrom).toBeNull()
  })
})
