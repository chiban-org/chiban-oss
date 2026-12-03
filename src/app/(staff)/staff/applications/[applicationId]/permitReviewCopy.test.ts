import { describe, expect, it } from 'vitest'
import { PERIOD_CHANGED_COPY } from '@/features/permitReview/openPeriod'
import { reviewRefusal, standsCopy, survivedCopy } from './permitReviewCopy'

describe('permit review refusal copy', () => {
  it('shows the period-changed copy when another entry closed the period first', () => {
    expect(reviewRefusal('period_changed', 'reviewedOn')).toEqual({
      ok: false,
      error: PERIOD_CHANGED_COPY,
    })
  })

  it('puts a future date on the field that holds it', () => {
    expect(reviewRefusal('future_date', 'sentOn')).toMatchObject({
      ok: false,
      fieldErrors: { sentOn: 'Enter a date that is today or earlier.' },
    })
  })

  it('says the next period waits for reinstatement when a suspended permit survives', () => {
    expect(survivedCopy(null)).toBe(
      "Board's findings recorded. The permit stands. The next review period starts when the permit is reinstated.",
    )
    expect(standsCopy('2029-02-22')).toBe('The permit stands and the next period has started.')
  })
})
