import { describe, expect, it } from 'vitest'
import { computeFees, type FeeContext } from '@/features/fees/computeFees'
import { restrictionFeeCaps } from '@/features/fees/restrictionFeeLines'
import { XX_RESTRICTION_FEE } from '@/test/packs/xx/followUps'

const SCHEDULE = {
  key: 'clerk',
  lines: [
    {
      code: 'clerk_completion',
      label: 'Completion',
      due: 'at_intake' as const,
      expr: { op: 'flat' as const, cents: 1050 },
      townSets: true as const,
    },
  ],
}

const context = (overrides: FeeContext['overrides']): FeeContext => ({
  values: {},
  facts: { classification: null, dwellingUnits: null, afterTheFact: false },
  counts: { abutters: { state: 'known', value: 0 } as FeeContext['counts']['abutters'] },
  stage: 'at_intake',
  overrides,
  caps: restrictionFeeCaps(XX_RESTRICTION_FEE),
})

describe('the completion charge cap at assessment', () => {
  it('holds a set amount above the cap to the cap', () => {
    const result = computeFees(
      SCHEDULE,
      context([{ feeCode: 'clerk_completion', kind: 'set_amount', amountCents: 2500 }]),
    )
    expect(result.totalCents).toBe(1050)
    expect(result.lines[0]?.explanation.at(-1)).toBe(
      'Held to the most allowed, $10.50 (Vellmora Land Act 9(2))',
    )
  })

  it('leaves a set amount under the cap alone', () => {
    const result = computeFees(
      SCHEDULE,
      context([{ feeCode: 'clerk_completion', kind: 'set_amount', amountCents: 500 }]),
    )
    expect(result.totalCents).toBe(500)
  })

  it('names no cap when the pack has no restriction fee', () => {
    expect(restrictionFeeCaps(null)).toEqual([])
  })
})
