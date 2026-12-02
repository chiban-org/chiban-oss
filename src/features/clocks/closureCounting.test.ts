import { describe, expect, it } from 'vitest'
import { computeDue } from '@/features/clocks/computeDue'
import { buildTownCalendar } from '@/features/clocks/townCalendar'
import type { CountingPolicy, PackHoliday } from '@/features/packs/schema'
import { XX_COUNTING, xxHolidays } from '@/test/packs/xx/calendar'
import { XX_CLOSURES_COUNT } from '@/test/packs/xx/closureCounting'
import type { CivilDate } from '@/types/civilDate'

const d = (s: string) => s as CivilDate

const CLOSURE = {
  kind: 'one_off' as const,
  closedOn: d('2027-03-10'),
  reason: 'Water main',
  removedOn: null,
}

function dueWith(
  holidays: (year: number) => PackHoliday[],
  policy: CountingPolicy,
  start: string,
  n: number,
) {
  const calendar = buildTownCalendar({ holidays, counting: policy }, [CLOSURE])
  return computeDue({
    start: d(start),
    length: { unit: 'business_days', value: n },
    direction: 'after',
    clockType: 'action_due',
    holidays: calendar.current,
    policy,
  })
}

const due = (policy: CountingPolicy, start: string, n: number) =>
  dueWith(xxHolidays, policy, start, n)

function withLegalHoliday(date: string) {
  const holidays = (year: number): PackHoliday[] => [
    ...xxHolidays(year),
    { date: d(date), name: 'Proclaimed day', citation: 'c', status: 'legal_holiday', key: 'p' },
  ]
  return dueWith(holidays, XX_CLOSURES_COUNT.counting, '2027-03-08', 5)
}

describe('office closures under counting', () => {
  it('an absent officeClosures still skips a mid-period one-off closure', () => {
    expect(due(XX_COUNTING, '2027-03-08', 5)).toEqual({ due: '2027-03-16', rolledFrom: null })
  })

  it('counts a mid-period one-off closure when the policy says count', () => {
    expect(due(XX_CLOSURES_COUNT.counting, '2027-03-08', 5)).toEqual({
      due: '2027-03-15',
      rolledFrom: null,
    })
  })

  it('rolls a last day that lands on a one-off closure under count', () => {
    expect(due(XX_CLOSURES_COUNT.counting, '2027-03-05', 3)).toEqual({
      due: '2027-03-11',
      rolledFrom: '2027-03-10',
    })
  })

  it('skips a legal holiday as an intermediate day under count', () => {
    expect(withLegalHoliday('2027-03-10').due).toBe('2027-03-16')
  })

  it('does not roll a last day on a closure when the move is stay', () => {
    const stay: CountingPolicy = {
      ...XX_CLOSURES_COUNT.counting,
      rollForward: { scope: 'none', citation: 'c' },
    }
    expect(due(stay, '2027-03-05', 3)).toEqual({ due: '2027-03-10', rolledFrom: null })
  })
})
