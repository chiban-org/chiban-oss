import { describe, expect, it } from 'vitest'
import type { CivilDate } from '@/types/civilDate'
import { effectiveDateOf } from './effectiveDate'

const d = (s: string) => s as CivilDate
const clock = {
  startDate: d('2027-01-15'),
  computedDue: d('2027-02-15'),
  rolledFrom: d('2027-02-14'),
  currentDue: d('2027-03-01'),
  lengthUnit: 'days' as const,
}

describe('effective dates of operation-of-law moves', () => {
  it.each([
    ['original_due', '2027-02-14'],
    ['adjusted_due', '2027-03-01'],
    ['fired_on', '2027-03-02'],
    ['clock_start', '2027-01-15'],
    ['request_on', '2027-02-18'],
  ] as const)('dates %s', (source, expected) =>
    expect(effectiveDateOf(source, clock, d('2027-02-18'))).toBe(expected))

  it('uses the computed due when nothing rolled', () =>
    expect(effectiveDateOf('original_due', { ...clock, rolledFrom: null }, null)).toBe(
      '2027-02-15',
    ))

  it('fires an hour clock on the civil date of its due instant', () =>
    expect(effectiveDateOf('fired_on', { ...clock, lengthUnit: 'hours' }, null)).toBe('2027-03-01'))

  it('has no request date to offer without a request', () =>
    expect(effectiveDateOf('request_on', clock, null)).toBeNull())
})
