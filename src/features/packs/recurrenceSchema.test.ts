import { describe, expect, it } from 'vitest'
import type { ClockRule, PackRule } from '@/features/packs/schema'
import { followUpIssues } from '@/features/packs/schema/followUpIssues'
import { PackManifestSchema } from '@/features/packs/schema/manifest'
import { XX_PACK } from '@/test/packs/xx'
import { REVIEW_NOTICE_RULE, REVIEW_RULE, XX_PERMIT_REVIEW } from '@/test/packs/xx/permitReview'

const RECURRENCE_ISSUE =
  'clock xx.review.annual has a recurrence and must be an action_due clock started by permit_issued'
const LAPSE_ISSUE =
  'clock xx.review.annual has a recurrence and must not lapse, void or decide by operation of law'
const NOTICE_ISSUE =
  'clock xx.review.hearing_notice starts at review_hearing_scheduled and must be a before-direction notice_lead clock'

function issuesOf(rules: PackRule[]): string[] {
  return followUpIssues({ rules, roles: XX_PACK.manifest.roles })
}

function withReview(patch: Partial<ClockRule>): PackRule[] {
  return [{ ...REVIEW_RULE, ...patch }]
}

function withNotice(patch: Partial<ClockRule>): PackRule[] {
  return [{ ...REVIEW_NOTICE_RULE, ...patch }]
}

describe('follow-up manifest checks', () => {
  it('refuses recurrence outside an action_due clock started by permit_issued', () => {
    expect(issuesOf(withReview({ startEvent: 'board_vote' }))).toContain(RECURRENCE_ISSUE)
    expect(issuesOf(withReview({ clockType: 'exercise_by' }))).toContain(RECURRENCE_ISSUE)
  })

  it('refuses recurrence on a clock that lapses, voids or decides by operation of law', () => {
    expect(issuesOf(withReview({ consequence: { kind: 'lapse', text: 'x' } }))).toContain(
      LAPSE_ISSUE,
    )
  })

  it('refuses a review hearing notice that is not a before-direction notice_lead clock', () => {
    expect(issuesOf(withNotice({ direction: 'after', clockType: 'action_due' }))).toContain(
      NOTICE_ISSUE,
    )
  })

  it('refuses two rules bound to the review hearing start event under one key family', () => {
    const second = { ...REVIEW_NOTICE_RULE, key: 'xx.review.hearing_notice_2' } as PackRule
    expect(issuesOf([...withNotice({}), second])).toContain(
      'more than one notice_lead clock starts at review_hearing_scheduled',
    )
  })

  it('accepts the review rules', () => {
    expect(issuesOf([REVIEW_RULE, REVIEW_NOTICE_RULE])).toEqual([])
  })

  it('accepts the permit review variant manifest', () => {
    expect(PackManifestSchema.safeParse(XX_PERMIT_REVIEW.manifest).success).toBe(true)
  })
})
