import { eq } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
import { clocks, permitReviews } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { requireDue } from '@/features/clocks/clockDue'
import { startNextPeriod } from '@/features/clocks/recurrence'
import {
  type FollowUpEvidenceRefusal,
  followUpEvidenceRefusal,
} from '@/features/followUps/evidence'
import {
  lockedReviewPeriod,
  type OpenReviewPeriod,
  type ReviewError,
} from '@/features/permitReview/openPeriod'
import { townToday } from '@/features/town/today'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type { ReviewError }

export type PeriodFound = { applicationId: string; actor: Actor; on: CivilDate; row: ReviewRow }
type ReviewRow = Omit<
  typeof permitReviews.$inferInsert,
  'applicationId' | 'clockId' | 'reviewedOn' | 'recordedBy'
>

export async function closePeriod(
  tx: Tx,
  period: OpenReviewPeriod,
  found: PeriodFound,
  action: string,
  signal: AbortSignal,
): Promise<string> {
  await tx
    .update(clocks)
    .set({ status: 'met', metOn: found.on })
    .where(eq(clocks.id, period.clock.id))
  const [review] = await tx
    .insert(permitReviews)
    .values({
      ...found.row,
      applicationId: found.applicationId,
      clockId: period.clock.id,
      reviewedOn: found.on,
      recordedBy: found.actor.userId,
    })
    .returning({ id: permitReviews.id })
  const reviewId = review?.id ?? ''
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: found.actor.userId },
      action,
      entityType: 'application',
      entityId: found.applicationId,
      after: { reviewId, result: found.row.result, reviewedOn: found.on },
    },
    signal,
  )
  return reviewId
}

export async function recordCompliantReview(
  db: Db,
  actor: Actor,
  input: { applicationId: string; expectedClockId: string; reviewedOn: CivilDate },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ reviewId: string; nextDueOn: CivilDate }, ReviewError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'application.manage', signal)))
    return err('forbidden')
  return await transactionResult(db, async (tx) => {
    const period = await lockedReviewPeriod(
      tx,
      {
        applicationId: input.applicationId,
        expectedClockId: input.expectedClockId,
        on: input.reviewedOn,
      },
      signal,
      now,
    )
    if (!period.ok) return period
    const reviewId = await closePeriod(
      tx,
      period.value,
      {
        applicationId: input.applicationId,
        actor,
        on: input.reviewedOn,
        row: { result: 'compliant' },
      },
      'permit_review.compliant',
      signal,
    )
    const next = await startNextPeriod(
      tx,
      { applicationId: input.applicationId, rule: period.value.rule, from: input.reviewedOn },
      signal,
    )
    const [started] = await tx
      .select({ due: clocks.currentDue })
      .from(clocks)
      .where(eq(clocks.id, next))
    return ok({
      reviewId,
      nextDueOn: started === undefined ? input.reviewedOn : requireDue({ currentDue: started.due }),
    })
  })
}

export type NonCompliantError =
  | ReviewError
  | 'copy_not_same_day'
  | 'report_before_review'
  | 'noncompliance_required'
  | FollowUpEvidenceRefusal

export async function recordNonCompliantReview(
  db: Db,
  actor: Actor,
  input: {
    applicationId: string
    expectedClockId: string
    reviewedOn: CivilDate
    noncompliance: string
    reportDocumentId: string
    reportedOn: CivilDate
    landownerCopiedOn: CivilDate
  },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ reviewId: string }, NonCompliantError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'application.manage', signal)))
    return err('forbidden')
  const noncompliance = input.noncompliance.trim()
  if (noncompliance === '') return err('noncompliance_required')
  if (input.landownerCopiedOn !== input.reportedOn) return err('copy_not_same_day')
  if (compareCivil(input.reportedOn, input.reviewedOn) < 0) return err('report_before_review')
  return await transactionResult<{ reviewId: string }, NonCompliantError>(db, async (tx) => {
    const period = await lockedReviewPeriod(
      tx,
      {
        applicationId: input.applicationId,
        expectedClockId: input.expectedClockId,
        on: input.reviewedOn,
      },
      signal,
      now,
    )
    if (!period.ok) return period
    if (compareCivil(input.reportedOn, await townToday(tx, now, signal)) > 0) {
      return err('future_date')
    }
    const refusal = await followUpEvidenceRefusal(tx, input.applicationId, input.reportDocumentId)
    if (refusal !== null) return err(refusal)
    const reviewId = await closePeriod(
      tx,
      period.value,
      {
        applicationId: input.applicationId,
        actor,
        on: input.reviewedOn,
        row: {
          result: 'not_compliant',
          noncompliance,
          reportDocumentId: input.reportDocumentId,
          reportedOn: input.reportedOn,
          landownerCopiedOn: input.landownerCopiedOn,
        },
      },
      'permit_review.not_compliant',
      signal,
    )
    return ok({ reviewId })
  })
}
