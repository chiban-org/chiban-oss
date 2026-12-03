'use server'

import { z } from 'zod'
import { optionalRecordId } from '@/features/input/optionalRecordId'
import { checkbox, civilDate, recordId, requiredText } from '@/features/input/schemas'
import { recordReviewBoardResult } from '@/features/permitReview/boardResult'
import { recordReviewHearingNotice, scheduleReviewHearing } from '@/features/permitReview/hearing'
import { recordCompliantReview, recordNonCompliantReview } from '@/features/permitReview/reviews'
import { recordRevocationDecision } from '@/features/permitReview/revocation'
import { recordConditionsSatisfied } from '@/features/permitReview/satisfied'
import type { ActionResult } from '@/server/actionRunner'
import { runStaffForm } from '@/server/formInput'
import { applicationIdField } from './actionInput'
import { reviewRefusal } from './permitReviewCopy'

const PERIOD = {
  applicationId: applicationIdField(),
  expectedClockId: recordId('the review period'),
}
const REVIEW = { reviewId: recordId('the review') }

const COMPLIANT_FORM = z.object({ ...PERIOD, reviewedOn: civilDate('the date of the review') })
const NON_COMPLIANT_FORM = z.object({
  ...PERIOD,
  reviewedOn: civilDate('the date of the review'),
  noncompliance: requiredText('what does not comply', { max: 4000 }),
  reportDocumentId: recordId('the report'),
  reportedOn: civilDate('the date the report was delivered'),
  landownerCopiedOn: civilDate('the date the landowner received a copy'),
})
const SATISFIED_FORM = z.object({
  ...PERIOD,
  requestedOn: civilDate('the date of the request'),
  determinedOn: civilDate('the date of the determination'),
  facts: requiredText('the facts', { max: 4000 }),
})
const SCHEDULE_FORM = z.object({ ...REVIEW, meetingId: recordId('the meeting') })
const NOTICE_FORM = z.object({
  ...REVIEW,
  expectedMeetingId: recordId('the hearing meeting'),
  expectedNoticeClockId: optionalRecordId('the notice deadline'),
  sentOn: civilDate('the date the notice was sent'),
  documentId: recordId('the notice'),
})
const RESULT_FORM = z.object({
  ...REVIEW,
  decidedOn: civilDate("the date of the board's result"),
  reportTrue: checkbox(),
  noStepsTaken: checkbox(),
  authorizesRevocation: checkbox(),
  findings: requiredText("the board's findings", { max: 4000 }),
})
const REVOCATION_FORM = z.object({
  ...REVIEW,
  actedOn: civilDate("the date of the official's decision"),
  revoke: z.enum(['revoke', 'keep']),
})

function standsCopy(nextDueOn: string | null): string {
  return nextDueOn === null
    ? 'The permit stands. The next review period starts when the permit is reinstated.'
    : 'The permit stands and the next period has started.'
}

function survivedCopy(nextDueOn: string | null): string {
  return `Board's findings recorded. ${standsCopy(nextDueOn)}`
}

export async function recordCompliantReviewAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, COMPLIANT_FORM, async ({ db, actor, signal }, input) => {
    const result = await recordCompliantReview(db, actor, input, signal)
    if (result.ok) return { ok: true, message: 'Review recorded. The next period has started.' }
    return reviewRefusal(result.error, 'reviewedOn')
  })
}

export async function recordNonCompliantReviewAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, NON_COMPLIANT_FORM, async ({ db, actor, signal }, input) => {
    const result = await recordNonCompliantReview(db, actor, input, signal)
    if (result.ok) return { ok: true, message: 'Non-compliance report recorded.' }
    return reviewRefusal(result.error, 'reviewedOn')
  })
}

export async function recordConditionsSatisfiedAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, SATISFIED_FORM, async ({ db, actor, signal }, input) => {
    const result = await recordConditionsSatisfied(db, actor, input, signal)
    if (result.ok) return { ok: true, message: 'Conditions recorded as permanently satisfied.' }
    return reviewRefusal(result.error, 'determinedOn')
  })
}

export async function scheduleReviewHearingAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, SCHEDULE_FORM, async ({ db, actor, signal }, input) => {
    const result = await scheduleReviewHearing(db, actor, input, signal)
    if (result.ok) return { ok: true, message: 'Review hearing scheduled.' }
    return reviewRefusal(result.error, 'meetingId')
  })
}

export async function recordReviewHearingNoticeAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, NOTICE_FORM, async ({ db, actor, signal }, input) => {
    const result = await recordReviewHearingNotice(db, actor, input, signal)
    if (result.ok) {
      return {
        ok: true,
        message: result.value.late ? 'Notice recorded. It was sent late.' : 'Notice recorded.',
      }
    }
    return reviewRefusal(result.error, 'sentOn')
  })
}

export async function recordReviewBoardResultAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, RESULT_FORM, async ({ db, actor, signal }, input) => {
    const result = await recordReviewBoardResult(db, actor, input, signal)
    if (result.ok) {
      return {
        ok: true,
        message: result.value.survived
          ? survivedCopy(result.value.nextDueOn)
          : "Board's findings recorded. The official may now decide on revocation.",
      }
    }
    return reviewRefusal(result.error, 'decidedOn')
  })
}

export async function recordRevocationDecisionAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, REVOCATION_FORM, async ({ db, actor, signal }, input) => {
    const result = await recordRevocationDecision(
      db,
      actor,
      { reviewId: input.reviewId, actedOn: input.actedOn, revoke: input.revoke === 'revoke' },
      signal,
    )
    if (result.ok) {
      return {
        ok: true,
        message:
          input.revoke === 'revoke'
            ? 'The permit is revoked.'
            : `Decision recorded. ${standsCopy(result.value.nextDueOn)}`,
      }
    }
    if (typeof result.error !== 'string') {
      const blocked = result.error.gateBlocked.map((g) => g.label).join(', ')
      return { ok: false, error: `The permit cannot be closed yet: ${blocked}.` }
    }
    return reviewRefusal(result.error, 'actedOn')
  })
}
