import { describe, expect, it } from 'vitest'
import type { FeeStage } from '@/features/fees/feeSchema'
import { restrictionFeeLineIssues } from '@/features/fees/restrictionFeeLines'
import { XX_RESTRICTION_FEE } from '@/test/packs/xx/followUps'

const line = (
  code: string,
  cents: number,
  due: FeeStage = 'at_intake',
  op: 'flat' | 'per_unit' = 'flat',
) => ({
  code,
  label: code,
  due,
  townSets: true as const,
  expr:
    op === 'flat'
      ? { op, cents }
      : { op, source: { kind: 'field' as const, field: 'acres' }, centsPerUnit: cents },
})

describe('the clerk restriction fee lines', () => {
  it('returns no issue when the pack has no restriction fee', () => {
    expect(
      restrictionFeeLineIssues([line('clerk_completion', 99_999, 'at_approval')], null),
    ).toEqual([])
  })

  it('accepts a completion charge of exactly $10.50 collected at intake', () => {
    expect(
      restrictionFeeLineIssues(
        [line('clerk_filing', 4600), line('clerk_completion', 1050)],
        XX_RESTRICTION_FEE,
      ),
    ).toEqual([])
  })

  it('refuses a completion charge over the cap', () => {
    expect(restrictionFeeLineIssues([line('clerk_completion', 1051)], XX_RESTRICTION_FEE)).toEqual([
      {
        index: 0,
        field: 'expr',
        message: "The clerk's completion charge may be at most $10.50 (Vellmora Land Act 9(2)).",
      },
    ])
  })

  it('refuses a completion charge that is not a flat amount', () => {
    expect(
      restrictionFeeLineIssues(
        [line('clerk_completion', 10, 'at_intake', 'per_unit')],
        XX_RESTRICTION_FEE,
      )[0]?.message,
    ).toBe("The clerk's completion charge must be a flat amount.")
  })

  it('refuses either line due at any stage but intake', () => {
    expect(
      restrictionFeeLineIssues([line('clerk_filing', 4600, 'at_approval')], XX_RESTRICTION_FEE),
    ).toEqual([
      {
        index: 0,
        field: 'due',
        message: 'Collect this fee when the application is filed (Vellmora Land Act 9(2)).',
      },
    ])
  })
})
