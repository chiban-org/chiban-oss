import { eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { permitReviewHearings, permitReviews } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { loadApplicationContext } from '@/features/applications/context'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { getMeeting } from '@/features/boards/meetings'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { restartAfterReview } from '@/features/permitReview/nextPeriod'
import { currentNoticeClock, reviewNoticeRuleKey } from '@/features/permitReview/noticeRule'
import { townToday } from '@/features/town/today'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type BoardResultError =
  | 'forbidden'
  | 'not_found'
  | 'not_scheduled'
  | 'meeting_cancelled'
  | 'notice_missing'
  | 'notice_late'
  | 'before_hearing'
  | 'future_date'
  | 'findings_required'
  | 'authorization_needs_both_findings'
  | 'already_decided'

export interface ReviewBoardResultInput {
  reviewId: string
  decidedOn: CivilDate
  reportTrue: boolean
  noStepsTaken: boolean
  authorizesRevocation: boolean
  findings: string
}

export async function recordReviewBoardResult(
  db: Db,
  actor: Actor,
  input: ReviewBoardResultInput,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ survived: boolean; nextDueOn: CivilDate | null }, BoardResultError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  const findings = input.findings.trim()
  if (findings === '') return err('findings_required')
  if (input.authorizesRevocation && !(input.reportTrue && input.noStepsTaken)) {
    return err('authorization_needs_both_findings')
  }
  return await transactionResult<
    { survived: boolean; nextDueOn: CivilDate | null },
    BoardResultError
  >(db, async (tx) => {
    await lockClosuresShared(tx)
    const [review] = await tx
      .select()
      .from(permitReviews)
      .where(eq(permitReviews.id, input.reviewId))
      .for('update')
    if (review === undefined) return err('not_found')
    const [hearing] = await tx
      .select()
      .from(permitReviewHearings)
      .where(eq(permitReviewHearings.reviewId, review.id))
      .for('update')
    if (hearing === undefined) return err('not_scheduled')
    if (hearing.boardDecidedOn !== null) return err('already_decided')
    const meeting = await getMeeting(tx, hearing.meetingId, signal)
    if (meeting === null) return err('not_scheduled')
    if (meeting.status !== 'scheduled') return err('meeting_cancelled')
    if (compareCivil(input.decidedOn, await townToday(tx, now, signal)) > 0)
      return err('future_date')
    if (compareCivil(input.decidedOn, meeting.meetingDate as CivilDate) < 0) {
      return err('before_hearing')
    }
    const app = await loadApplicationContext(tx, review.applicationId, signal)
    const clock = await currentNoticeClock(
      tx,
      review.applicationId,
      app === null ? null : reviewNoticeRuleKey(app),
    )
    if (clock !== null) {
      if (hearing.noticeSentOn === null) return err('notice_missing')
      if (compareCivil(hearing.noticeSentOn as CivilDate, clock.currentDue as CivilDate) > 0) {
        return err('notice_late')
      }
    }
    await tx
      .update(permitReviewHearings)
      .set({
        boardDecidedOn: input.decidedOn,
        reportTrue: input.reportTrue,
        noStepsTaken: input.noStepsTaken,
        authorizesRevocation: input.authorizesRevocation,
        findings,
        updatedAt: now,
      })
      .where(eq(permitReviewHearings.reviewId, review.id))
    const nextDueOn = input.authorizesRevocation
      ? null
      : await restartAfterReview(tx, review, signal)
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'permit_review.board_result',
        entityType: 'application',
        entityId: review.applicationId,
        after: {
          reviewId: review.id,
          decidedOn: input.decidedOn,
          reportTrue: input.reportTrue,
          noStepsTaken: input.noStepsTaken,
          authorizesRevocation: input.authorizesRevocation,
        },
      },
      signal,
    )
    return ok({ survived: !input.authorizesRevocation, nextDueOn })
  })
}
