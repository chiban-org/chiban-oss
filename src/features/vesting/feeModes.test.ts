import { describe, expect, it } from 'vitest'
import type { ConfigVersionRow } from '@/features/config/store'
import type { FeeContext, FeeOverrideInput } from '@/features/fees/computeFees'
import { computeVestedFees } from './feeModes'

function schedule(id: string, perUnitCents: number, flatCents: number): ConfigVersionRow {
  return {
    id,
    kind: 'fee_schedule',
    key: 'fees',
    version: 1,
    status: 'published',
    body: {
      key: 'fees',
      lines: [
        {
          code: 'units',
          label: 'Units',
          due: 'at_approval',
          expr: {
            op: 'per_unit',
            source: { kind: 'count_of', what: 'dwelling_units' },
            centsPerUnit: perUnitCents,
          },
        },
        { code: 'plan', label: 'Plan', due: 'at_approval', expr: { op: 'flat', cents: flatCents } },
      ],
    },
    upstreamTemplateId: null,
    upstreamTemplateVersion: null,
    rolledBackFrom: null,
    createdBy: 'u',
    createdAt: new Date('2027-01-01T00:00:00Z'),
    publishedBy: 'u',
    publishedAt: new Date('2027-01-01T12:00:00Z'),
    effectiveOn: '2027-01-01',
  }
}

function ctx(units: number, more: Partial<FeeContext> = {}): FeeContext {
  return {
    values: {},
    facts: { classification: 'residential', dwellingUnits: units, afterTheFact: false },
    counts: { abutters: { state: 'unknown' } },
    stage: 'at_approval',
    overrides: [],
    ...more,
  }
}

const SPLIT = {
  split: { vested: schedule('v', 1000, 300), current: schedule('c', 1500, 900) },
}
const TEN_VESTED = { field: 'dwelling_units', vestedUnits: 10 }

function amountOf(code: string, fees: ReturnType<typeof computeVestedFees>): number | null {
  const line = fees.computation.lines.find((l) => l.code === code)
  return line !== undefined && 'value' in line.amount ? line.amount.value : null
}

describe('computeVestedFees with a vested quantity', () => {
  it('splits the per-unit line and keeps the other lines on the vested schedule', () => {
    const fees = computeVestedFees(SPLIT, ctx(12), TEN_VESTED)
    expect(amountOf('units', fees)).toBe(13000)
    expect(amountOf('plan', fees)).toBe(300)
    expect(fees.computation.totalCents).toBe(13300)
    expect(fees.scheduleVersionId).toBe('v')
  })

  it('prices every unit at the current rate when no unit vested', () =>
    expect(
      amountOf('units', computeVestedFees(SPLIT, ctx(12), { ...TEN_VESTED, vestedUnits: 0 })),
    ).toBe(18000))

  it('leaves a per-unit line counting another quantity on the vested schedule', () =>
    expect(
      amountOf('units', computeVestedFees(SPLIT, ctx(12), { ...TEN_VESTED, field: 'lots' })),
    ).toBe(12000))

  it('leaves a manually set line alone', () => {
    const overrides: FeeOverrideInput[] = [
      { feeCode: 'units', kind: 'set_amount', amountCents: 4200 },
    ]
    expect(amountOf('units', computeVestedFees(SPLIT, ctx(12, { overrides }), TEN_VESTED))).toBe(
      4200,
    )
  })

  it('holds a split line to its cap', () => {
    const caps = [{ feeCode: 'units', maxCents: 11000, citationLabel: 'Act 1' }]
    expect(amountOf('units', computeVestedFees(SPLIT, ctx(12, { caps }), TEN_VESTED))).toBe(11000)
  })

  it('prices a dependent line on the split base', () => {
    const surcharge = {
      code: 'surcharge',
      label: 'Surcharge',
      due: 'at_approval' as const,
      expr: { op: 'percent_of' as const, codes: ['units'], basisPoints: 1000 },
    }
    const withSurcharge = (row: ConfigVersionRow): ConfigVersionRow => {
      const body = row.body as { key: string; lines: unknown[] }
      return { ...row, body: { ...body, lines: [...body.lines, surcharge] } }
    }
    const versions = {
      split: {
        vested: withSurcharge(schedule('v', 1000, 300)),
        current: withSurcharge(schedule('c', 1500, 900)),
      },
    }
    const fees = computeVestedFees(versions, ctx(12), TEN_VESTED)
    expect(amountOf('units', fees)).toBe(13000)
    expect(amountOf('surcharge', fees)).toBe(1300)
  })
})
