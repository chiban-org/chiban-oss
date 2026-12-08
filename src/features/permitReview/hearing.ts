import { and, eq, inArray } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { clocks, permitReviewHearings, permitReviews } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { loadApplicationContext } from '@/features/applications/context'
import { lockApplication } from '@/features/applications/lockApplication'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { boardOfApplication } from '@/features/boards/boardOf'
import { getMeeting } from '@/features/boards/meetings'
import { requireDue } from '@/features/clocks/clockDue'
import { startClocksFor } from '@/features/clocks/startClocks'
import {
  type FollowUpEvidenceRefusal,
  followUpEvidenceRefusal,
} from '@/features/followUps/evidence'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import {
  currentNoticeClock,
  hearingNoticeClock,
  reviewNoticeRuleKey,
  supersedeNoticeClocks,
} from '@/features/permitReview/noticeRule'
import { townToday } from '@/features/town/today'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type ScheduleHearingError =
  | 'forbidden'
  | 'not_found'
  | 'not_non_compliant'
  | 'meeting_not_found'
  | 'wrong_board'
  | 'before_report'
  | 'already_decided'
  | 'same_meeting'

export async function scheduleReviewHearing(
  db: Db,
  actor: Actor,
  input: { reviewId: string; meetingId: string },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ noticeDueOn: CivilDate | null }, ScheduleHearingError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'application.manage', signal)))
    return err('forbidden')
  return await transactionResult<{ noticeDueOn: CivilDate | null }, ScheduleHearingError>(
    db,
    async (tx) => {
      await lockClosuresShared(tx)
      const [review] = await tx
        .select()
        .from(permitReviews)
        .where(eq(permitReviews.id, input.reviewId))
        .for('update')
      if (review === undefined) return err('not_found')
      if (review.result !== 'not_compliant' || review.reportedOn === null) {
        return err('not_non_compliant')
      }
      await lockApplication(tx, review.applicationId)
      const app = await loadApplicationContext(tx, review.applicationId, signal)
      if (app === null) return err('not_found')
      const meeting = await getMeeting(tx, input.meetingId, signal)
      if (meeting === null || meeting.status !== 'scheduled') return err('meeting_not_found')
      if (meeting.boardKind !== boardOfApplication(app)) return err('wrong_board')
      if (compareCivil(meeting.meetingDate as CivilDate, review.reportedOn as CivilDate) < 0) {
        return err('before_report')
      }
      const [held] = await tx
        .select()
        .from(permitReviewHearings)
        .where(eq(permitReviewHearings.reviewId, review.id))
        .for('update')
      if (held?.boardDecidedOn != null) return err('already_decided')
      if (held?.meetingId === meeting.id) return err('same_meeting')
      const noticeKey = reviewNoticeRuleKey(app)
      await supersedeNoticeClocks(tx, review.applicationId, noticeKey)
      await startClocksFor(
        tx,
        review.applicationId,
        'review_hearing_scheduled',
        meeting.meetingDate as CivilDate,
        signal,
      )
      const clock = await currentNoticeClock(tx, review.applicationId, noticeKey)
      const placed = {
        meetingId: meeting.id,
        noticeClockId: clock?.id ?? null,
        noticeSentOn: null,
        noticeDocumentId: null,
        scheduledBy: actor.userId,
      }
      await tx
        .insert(permitReviewHearings)
        .values({ reviewId: review.id, ...placed })
        .onConflictDoUpdate({
          target: permitReviewHearings.reviewId,
          set: { ...placed, updatedAt: now },
        })
      await writeAudit(
        tx,
        {
          actor: { kind: 'user', userId: actor.userId },
          action: 'permit_review.hearing_scheduled',
          entityType: 'application',
          entityId: review.applicationId,
          after: { reviewId: review.id, meetingId: meeting.id, meetingDate: meeting.meetingDate },
        },
        signal,
      )
      return ok({ noticeDueOn: (clock?.currentDue ?? null) as CivilDate | null })
    },
  )
}

export type HearingNoticeError =
  | 'forbidden'
  | 'not_found'
  | 'not_scheduled'
  | 'already_decided'
  | 'hearing_changed'
  | 'future_date'
  | 'after_hearing'
  | FollowUpEvidenceRefusal

export async function recordReviewHearingNotice(
  db: Db,
  actor: Actor,
  input: {
    reviewId: string
    sentOn: CivilDate
    documentId: string
    expectedMeetingId: string
    expectedNoticeClockId: string | null
  },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ late: boolean }, HearingNoticeError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'application.manage', signal)))
    return err('forbidden')
  return await transactionResult<{ late: boolean }, HearingNoticeError>(db, async (tx) => {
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
    if (
      hearing.meetingId !== input.expectedMeetingId ||
      hearing.noticeClockId !== input.expectedNoticeClockId
    ) {
      return err('hearing_changed')
    }
    const meeting = await getMeeting(tx, hearing.meetingId, signal)
    if (meeting === null) return err('not_scheduled')
    if (compareCivil(input.sentOn, await townToday(tx, now, signal)) > 0) return err('future_date')
    if (compareCivil(input.sentOn, meeting.meetingDate as CivilDate) > 0)
      return err('after_hearing')
    const refusal = await followUpEvidenceRefusal(tx, review.applicationId, input.documentId)
    if (refusal !== null) return err(refusal)
    const clock = await hearingNoticeClock(tx, hearing.noticeClockId)
    const late = clock !== null && compareCivil(input.sentOn, requireDue(clock)) > 0
    await tx
      .update(permitReviewHearings)
      .set({ noticeSentOn: input.sentOn, noticeDocumentId: input.documentId, updatedAt: now })
      .where(eq(permitReviewHearings.reviewId, review.id))
    if (clock !== null) {
      await tx
        .update(clocks)
        .set({ status: 'met', metOn: input.sentOn })
        .where(and(eq(clocks.id, clock.id), inArray(clocks.status, ['running', 'overdue'])))
    }
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'permit_review.hearing_notice',
        entityType: 'application',
        entityId: review.applicationId,
        after: { reviewId: review.id, sentOn: input.sentOn, late },
      },
      signal,
    )
    return ok({ late })
  })
}
