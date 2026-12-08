import { describe, expect, it } from 'vitest'
import type { CivilDate } from '@/types/civilDate'
import { accruedFineCents } from './fineAccrual'

const d = (s: string) => s as CivilDate

const fine = {
  amountCents: 0,
  perDayCents: 2500,
  accruesFrom: d('2027-02-01'),
  accruesUntil: null,
  capCents: null,
  reducedToCents: null,
}

describe('accruedFineCents', () => {
  it('accrues each day through the as-of date', () =>
    expect(accruedFineCents(fine, d('2027-02-10'), [])).toBe(25000))
  it('skips days a hold paused', () =>
    expect(
      accruedFineCents(fine, d('2027-02-10'), [{ from: d('2027-02-05'), to: d('2027-02-08') }]),
    ).toBe(17500))
  it('stops at the cap', () =>
    expect(accruedFineCents({ ...fine, capCents: 15000 }, d('2027-02-10'), [])).toBe(15000))
  it('uses the reduced amount once reduced', () =>
    expect(accruedFineCents({ ...fine, reducedToCents: 10000 }, d('2027-03-01'), [])).toBe(10000))
  it('stops accruing after the last accrual day', () =>
    expect(accruedFineCents({ ...fine, accruesUntil: d('2027-02-04') }, d('2027-03-01'), [])).toBe(
      10000,
    ))
  it('accrues nothing before the first accrual day', () =>
    expect(accruedFineCents(fine, d('2027-01-20'), [])).toBe(0))
  it('counts an unreleased hold through the as-of date', () =>
    expect(accruedFineCents(fine, d('2027-02-10'), [{ from: d('2027-02-09'), to: null }])).toBe(
      20000,
    ))
  it('is the fixed amount of a fine with no daily rate', () =>
    expect(
      accruedFineCents(
        { ...fine, amountCents: 50000, perDayCents: null, accruesFrom: null },
        d('2027-02-10'),
        [{ from: d('2027-02-01'), to: null }],
      ),
    ).toBe(50000))
})
