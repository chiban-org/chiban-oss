import { describe, expect, it } from 'vitest'
import { checkAdjustment } from '@/features/clocks/adjustClock'
import { adjustmentAllowed } from '@/features/clocks/adjustmentKinds'
import { allowedAdjustmentKinds } from '@/features/clocks/explainClock'
import type { ClockRule } from '@/features/packs/schema'
import { clockShapeIssues } from '@/features/packs/schema/clockShapeIssues'
import { XX_FIXED_CLOCK_RULE } from '@/test/packs/xx/fixedClock'

function rule(extension: ClockRule['extension'], waivable: boolean): ClockRule {
  return { extension, waivable } as ClockRule
}

describe('allowedAdjustmentKinds', () => {
  it('offers only a statutory exception when the rule allows neither extension nor waiver', () => {
    expect(allowedAdjustmentKinds(rule({ allowed: false, note: 'none' }, false))).toEqual([
      'statutory_exception',
    ])
  })

  it('adds extension when the rule allows it', () => {
    expect(allowedAdjustmentKinds(rule({ allowed: true, by: 'applicant_consent' }, false))).toEqual(
      ['extension', 'statutory_exception'],
    )
  })

  it('adds waiver when the rule is waivable', () => {
    expect(allowedAdjustmentKinds(rule({ allowed: false, note: 'none' }, true))).toEqual([
      'waiver',
      'statutory_exception',
    ])
  })
})

describe('allowedAdjustments on a rule', () => {
  const { allowedAdjustments: _none, ...withoutLimit } = XX_FIXED_CLOCK_RULE
  const open: ClockRule = {
    ...withoutLimit,
    extension: { allowed: true, by: 'board_good_cause' },
    waivable: true,
  }

  it('allows every kind when the field is absent and only the listed kinds otherwise', () => {
    const { allowedAdjustments: _removed, ...unlimited } = XX_FIXED_CLOCK_RULE
    expect(adjustmentAllowed(unlimited, 'tolling')).toBe(true)
    expect(adjustmentAllowed({ ...unlimited, allowedAdjustments: ['tolling'] }, 'tolling')).toBe(
      true,
    )
    expect(adjustmentAllowed({ ...unlimited, allowedAdjustments: ['tolling'] }, 'renewal')).toBe(
      false,
    )
    expect(adjustmentAllowed(XX_FIXED_CLOCK_RULE, 'statutory_floor')).toBe(false)
  })

  it('refuses before any other check', () => {
    expect(checkAdjustment(XX_FIXED_CLOCK_RULE, { kind: 'extension' })).toBe(
      'adjustment_not_allowed',
    )
    expect(checkAdjustment(XX_FIXED_CLOCK_RULE, { kind: 'statutory_exception' })).toBe(
      'adjustment_not_allowed',
    )
  })

  it('offers only the kinds the rule lists', () => {
    expect(allowedAdjustmentKinds(open)).toEqual(['extension', 'waiver', 'statutory_exception'])
    expect(allowedAdjustmentKinds({ ...open, allowedAdjustments: ['waiver'] })).toEqual(['waiver'])
    expect(allowedAdjustmentKinds(XX_FIXED_CLOCK_RULE)).toEqual([])
  })

  it('names a rule that allows extension or waiver but omits it', () => {
    expect(clockShapeIssues([{ ...open, allowedAdjustments: [] }])).toEqual([
      'clock xx.fixed.clock allows extension but allowedAdjustments omits it',
      'clock xx.fixed.clock is waivable but allowedAdjustments omits waiver',
    ])
    expect(clockShapeIssues([{ ...open, allowedAdjustments: ['extension', 'waiver'] }])).toEqual([])
    expect(clockShapeIssues([open])).toEqual([])
  })
})
