import { describe, expect, it } from 'vitest'
import { isRecurring, nextPeriodDue } from '@/features/clocks/recurrence'
import { XX_PACK } from '@/test/packs/xx'
import { clockRuleOf, REVIEW_RULE, XX_CALENDAR } from '@/test/packs/xx/permitReview'
import type { CivilDate } from '@/types/civilDate'

const d = (s: string) => s as CivilDate

describe('recurrence', () => {
  it('the next period runs 12 months from the review date', () => {
    expect(nextPeriodDue(REVIEW_RULE, d('2028-02-22'), XX_CALENDAR)).toBe('2029-02-22')
  })

  it('the next period uses recurrence.every, not length', () => {
    expect(
      nextPeriodDue(
        { ...REVIEW_RULE, length: { unit: 'months', value: 3 } },
        d('2028-02-22'),
        XX_CALENDAR,
      ),
    ).toBe('2029-02-22')
  })

  it('isRecurring is false for a rule without recurrence', () => {
    expect(isRecurring(clockRuleOf(XX_PACK, 'xx.bp.decision'))).toBe(false)
  })

  it('isRecurring is true for the review rule', () => {
    expect(isRecurring(REVIEW_RULE)).toBe(true)
  })
})
