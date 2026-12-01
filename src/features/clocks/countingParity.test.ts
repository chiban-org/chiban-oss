import { describe, expect, it } from 'vitest'
import {
  type ClockType,
  computeDue,
  type DueInput,
  type DueResult,
} from '@/features/clocks/computeDue'
import { type HolidayCalendar, makeHolidayCalendar } from '@/features/clocks/holidayCalendar'
import { packById } from '@/features/packs/registry'
import { addDays, addMonthsClamped, type CivilDate, dayOfWeek } from '@/types/civilDate'

type LegacyInput = Omit<DueInput, 'policy'>

function isNonBusinessDay(d: CivilDate, holidays: HolidayCalendar): boolean {
  const dow = dayOfWeek(d)
  return dow === 0 || dow === 6 || holidays.isHoliday(d)
}

function dueBeforePolicies(input: LegacyInput): DueResult {
  if (input.length.unit === 'business_days') {
    const step = input.direction === 'after' ? 1 : -1
    let due = input.start
    let remaining = input.length.value
    while (remaining > 0) {
      due = addDays(due, step)
      if (!isNonBusinessDay(due, input.holidays)) remaining -= 1
    }
    return { due, rolledFrom: null }
  }
  const signed = input.direction === 'after' ? input.length.value : -input.length.value
  const raw =
    input.length.unit === 'days'
      ? addDays(input.start, signed)
      : addMonthsClamped(input.start, signed)
  const rolls = input.clockType === 'filing_window' && input.direction === 'after'
  if (!rolls || !isNonBusinessDay(raw, input.holidays)) return { due: raw, rolledFrom: null }
  let due = raw
  while (isNonBusinessDay(due, input.holidays)) due = addDays(due, 1)
  return { due, rolledFrom: raw }
}

const CLOCK_TYPES: ClockType[] = ['action_due', 'filing_window', 'notice_lead', 'exercise_by']
const DIRECTIONS = ['after', 'before'] as const
const LENGTHS: DueInput['length'][] = [
  ...[1, 2, 3, 5, 6, 7, 8, 10, 14, 15, 21, 30, 45, 60, 65, 90, 95].map((value) => ({
    unit: 'days' as const,
    value,
  })),
  ...[1, 6, 12, 24].map((value) => ({ unit: 'months' as const, value })),
  ...[1, 3, 5, 10].map((value) => ({ unit: 'business_days' as const, value })),
]

function mismatches(packId: string): string[] {
  const pack = packById(packId)
  const holidays = makeHolidayCalendar((y) => pack.holidays(y))
  const found: string[] = []
  const last = '2029-12-31' as CivilDate
  for (let start = '2026-01-01' as CivilDate; start <= last; start = addDays(start, 1))
    for (const clockType of CLOCK_TYPES)
      for (const direction of DIRECTIONS)
        for (const length of LENGTHS) {
          const input = { start, length, direction, clockType, holidays }
          const actual = JSON.stringify(computeDue({ ...input, policy: pack.counting }))
          const expected = JSON.stringify(dueBeforePolicies(input))
          if (actual !== expected)
            found.push(
              `${packId} ${start} ${clockType} ${direction} ${JSON.stringify(length)}: ${actual} vs ${expected}`,
            )
        }
  return found
}

const d = (s: string) => s as CivilDate

function due(packId: string, start: string, value: number, clockType: ClockType) {
  const pack = packById(packId)
  return computeDue({
    start: d(start),
    length: { unit: 'days', value },
    direction: 'after',
    clockType,
    holidays: makeHolidayCalendar((y) => pack.holidays(y)),
    policy: pack.counting,
  })
}

describe('counting parity', () => {
  it('NH and Maine policies give the same due date and roll as the rule before counting policies, for every start day 2026-2029', () => {
    expect([...mismatches('nh'), ...mismatches('me')]).toEqual([])
  }, 120_000)

  it('pins the filing window rolls', () => {
    expect(due('nh', '2027-03-04', 30, 'filing_window')).toEqual({
      due: '2027-04-05',
      rolledFrom: '2027-04-03',
    })
    expect(due('nh', '2027-06-04', 30, 'filing_window')).toEqual({
      due: '2027-07-06',
      rolledFrom: '2027-07-04',
    })
    expect(due('nh', '2026-10-04', 30, 'filing_window')).toEqual({
      due: '2026-11-04',
      rolledFrom: '2026-11-03',
    })
    expect(due('nh', '2027-03-04', 30, 'action_due')).toEqual({
      due: '2027-04-03',
      rolledFrom: null,
    })
    expect(due('me', '2026-10-01', 30, 'filing_window')).toEqual({
      due: '2026-11-02',
      rolledFrom: '2026-10-31',
    })
  })

  it('pins the NH business day count', () => {
    const pack = packById('nh')
    expect(
      computeDue({
        start: d('2027-11-10'),
        length: { unit: 'business_days', value: 5 },
        direction: 'after',
        clockType: 'action_due',
        holidays: makeHolidayCalendar((y) => pack.holidays(y)),
        policy: pack.counting,
      }),
    ).toEqual({ due: '2027-11-18', rolledFrom: null })
  })
})
