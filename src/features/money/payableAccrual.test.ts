import { describe, expect, it } from 'vitest'
import type { CivilDate } from '@/types/civilDate'
import { accruedCents } from './payableAccrual'

const d = (s: string) => s as CivilDate

describe('accruedCents', () => {
  it('accrues simple interest by day', () =>
    expect(
      accruedCents(10000, { kind: 'interest', bpsPerYear: 900 }, d('2027-03-01'), d('2027-06-01')),
    ).toBe(227))
  it('accrues a daily penalty up to its cap', () =>
    expect(
      accruedCents(
        10000,
        { kind: 'per_day', cents: 100, capCents: 5000 },
        d('2027-03-01'),
        d('2027-06-01'),
      ),
    ).toBe(5000))
  it('accrues a daily penalty with no cap', () =>
    expect(
      accruedCents(10000, { kind: 'per_day', cents: 100 }, d('2027-03-01'), d('2027-03-11')),
    ).toBe(1000))
  it('accrues nothing without an accrual or before it starts', () => {
    expect(accruedCents(10000, null, d('2027-03-01'), d('2027-06-01'))).toBe(0)
    expect(
      accruedCents(10000, { kind: 'interest', bpsPerYear: 900 }, d('2027-03-01'), d('2027-02-01')),
    ).toBe(0)
  })
})
