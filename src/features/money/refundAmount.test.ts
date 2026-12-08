import { describe, expect, it } from 'vitest'
import { RefundAmountSchema } from '@/features/packs/schema/vocabulary/refunds'
import { refundCents } from './refundAmount'

describe('refundCents', () => {
  it('takes a percentage of the fee', () =>
    expect(refundCents({ percent: 5000 }, { feeCents: 20000, lateUnits: [3] })).toBe(10000))
  it('takes the greater of two amounts', () =>
    expect(
      refundCents(
        { greaterOf: [{ percent: 5000 }, { flatCents: 15000 }] },
        { feeCents: 20000, lateUnits: [3] },
      ),
    ).toBe(15000))
  it('charges a rate per late day up to its cap', () => {
    const rate = { perLateUnit: { unit: 'days', bps: 1000, capBps: 5000 } } as const
    expect(refundCents(rate, { feeCents: 20000, lateUnits: [3] })).toBe(6000)
    expect(refundCents(rate, { feeCents: 20000, lateUnits: [12] })).toBe(10000)
  })
  it('picks the band for the lateness', () => {
    const bands = {
      unit: 'days',
      bands: [
        { upToUnits: 5, bps: 1000 },
        { upToUnits: null, bps: 5000 },
      ],
    } as const
    expect(refundCents(bands, { feeCents: 20000, lateUnits: [4] })).toBe(2000)
    expect(refundCents(bands, { feeCents: 20000, lateUnits: [9] })).toBe(10000)
  })
  it('sums across clocks and never passes the fee', () => {
    const rate = { perLateUnit: { unit: 'days', bps: 1000 } } as const
    expect(refundCents(rate, { feeCents: 10000, lateUnits: [3, 4] })).toBe(7000)
    expect(refundCents(rate, { feeCents: 10000, lateUnits: [6, 7] })).toBe(10000)
  })
  it('rounds half up once, at the end', () =>
    expect(
      refundCents(
        { perLateUnit: { unit: 'days', bps: 25 } },
        { feeCents: 10001, lateUnits: [1, 1] },
      ),
    ).toBe(50))
  it('gives nothing by rate or band when no clock is late', () => {
    expect(
      refundCents({ perLateUnit: { unit: 'days', bps: 1000 } }, { feeCents: 10000, lateUnits: [] }),
    ).toBe(0)
    const bands = { unit: 'days', bands: [{ upToUnits: null, bps: 5000 }] } as const
    expect(refundCents(bands, { feeCents: 10000, lateUnits: [0] })).toBe(0)
  })
})

describe('RefundAmountSchema', () => {
  const problems = (value: unknown) => {
    const parsed = RefundAmountSchema.safeParse(value)
    return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
  }
  it('accepts ascending bands with one open band last', () =>
    expect(
      problems({
        unit: 'days',
        bands: [
          { upToUnits: 5, bps: 1000 },
          { upToUnits: null, bps: 5000 },
        ],
      }),
    ).toEqual([]))
  it('refuses bands out of order', () =>
    expect(
      problems({
        unit: 'days',
        bands: [
          { upToUnits: 9, bps: 1000 },
          { upToUnits: 5, bps: 2000 },
          { upToUnits: null, bps: 5000 },
        ],
      }),
    ).toContain('Refund bands must rise, and only the last band may be open.'))
  it('refuses a last band with a limit', () =>
    expect(problems({ unit: 'days', bands: [{ upToUnits: 5, bps: 1000 }] })).toContain(
      'Refund bands must rise, and only the last band may be open.',
    ))
  it('refuses basis points past 10000', () => expect(problems({ percent: 10001 })).not.toEqual([]))
  it('accepts a nested greater-of', () =>
    expect(problems({ greaterOf: [{ percent: 5000 }, { flatCents: 15000 }] })).toEqual([]))
})
