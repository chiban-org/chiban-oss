import { describe, expect, it } from 'vitest'
import { type ClockType, computeDue, type DueInput } from '@/features/clocks/computeDue'
import { describeCounting } from '@/features/clocks/describeCounting'
import { makeHolidayCalendar } from '@/features/clocks/holidayCalendar'
import { packById } from '@/features/packs/registry'
import { XX_COUNTING, xxHolidays } from '@/test/packs/xx/calendar'
import type { CivilDate } from '@/types/civilDate'

function words(
  holidays: DueInput['holidays'],
  policy: DueInput['policy'],
  clockType: ClockType,
  direction: 'after' | 'before',
  length: DueInput['length'],
  start: string,
): string {
  const input: DueInput = {
    start: start as CivilDate,
    length,
    direction,
    clockType,
    holidays,
    policy,
  }
  return describeCounting(input, computeDue(input))
}

const days = (value: number) => ({ unit: 'days' as const, value })

describe.each([
  ['nh', 'RSA 21:35 I', 'RSA 21:35 II', 'RSA 21:35 II'],
  [
    'me',
    'M.R. Civ. P. 6(a); 1 MRSA §71(12)',
    'M.R. Civ. P. 6(a); 1 MRSA §71(12)',
    'M.R. Civ. P. 6(a); 1 MRSA §71(12)',
  ],
])('%s counting wording', (id, dayCite, businessCite, rollCite) => {
  const pack = packById(id)
  const holidays = makeHolidayCalendar((y) => pack.holidays(y))
  const say = (
    clockType: ClockType,
    direction: 'after' | 'before',
    length: DueInput['length'],
    start: string,
  ) => words(holidays, pack.counting, clockType, direction, length, start)

  it('filing window', () => {
    expect(say('filing_window', 'after', days(30), '2027-03-04')).toBe(
      `30 calendar days after 2027-03-04. Start day excluded, last day included (${dayCite}). A last day on a Saturday, Sunday, or legal holiday moves to the next business day (${rollCite}).`,
    )
  })
  it('action due', () => {
    expect(say('action_due', 'after', days(30), '2027-03-04')).toBe(
      `30 calendar days after 2027-03-04. Start day excluded, last day included (${dayCite}). Does not move for weekends or holidays.`,
    )
  })
  it('business days', () => {
    expect(say('action_due', 'after', { unit: 'business_days', value: 5 }, '2027-07-01')).toBe(
      `5 business days after 2027-07-01. Start day excluded. Saturdays, Sundays, and legal holidays are not counted (${businessCite}). Does not move after counting.`,
    )
  })
  it('notice lead', () => {
    expect(say('notice_lead', 'before', days(10), '2027-05-20')).toBe(
      `10 calendar days before 2027-05-20. Start day excluded, last day included (${dayCite}).`,
    )
  })
  it('exercise by', () => {
    expect(say('exercise_by', 'after', { unit: 'months', value: 12 }, '2027-03-15')).toBe(
      `12 calendar months after 2027-03-15. Start day excluded, last day included (${dayCite}).`,
    )
  })
  it('filing window before', () => {
    expect(say('filing_window', 'before', days(21), '2027-06-26')).toBe(
      `21 calendar days before 2027-06-26. Start day excluded, last day included (${dayCite}). Does not move for weekends or holidays.`,
    )
  })
})

describe('xx counting wording', () => {
  const holidays = makeHolidayCalendar(xxHolidays)
  const say = (
    clockType: ClockType,
    direction: 'after' | 'before',
    length: DueInput['length'],
    start: string,
  ) => words(holidays, XX_COUNTING, clockType, direction, length, start)

  it('rolls every after period', () => {
    expect(say('action_due', 'after', days(30), '2027-02-01')).toBe(
      '30 calendar days after 2027-02-01. Start day excluded, last day included (Vellmora Calendar Act 2). A last day on a Saturday, Sunday, or legal holiday moves to the next business day (Vellmora Calendar Act 7).',
    )
  })
  it('moves a before period earlier', () => {
    expect(say('notice_lead', 'before', days(10), '2027-03-13')).toBe(
      '10 calendar days before 2027-03-13. Start day excluded, last day included (Vellmora Calendar Act 2). A last day on a Saturday, Sunday, or legal holiday moves to the business day before (Vellmora Calendar Act 4).',
    )
  })
  it('counts short periods in business days', () => {
    expect(say('action_due', 'after', days(5), '2027-02-26')).toBe(
      '5 calendar days after 2027-02-26. Start day excluded. Periods under 7 days do not count Saturdays, Sundays, or legal holidays (Vellmora Calendar Act 5).',
    )
  })
})
