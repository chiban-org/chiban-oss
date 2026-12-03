import type { Db } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { boardOfApplication } from '@/features/boards/boardOf'
import { consentDocumentChoices, type DocumentChoice } from '@/features/clocks/consentDocuments'
import { reviewNoticeRuleKey } from '@/features/permitReview/noticeRule'
import {
  type HearingRow,
  hearingOf,
  latestPeriod,
  meetingsFrom,
  noticeDueOf,
  type ReviewRow,
  recurringRuleKeys,
  reviewsOf,
} from '@/features/permitReview/panelRows'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'

export interface ReviewHearingView {
  meetingId: string
  noticeClockId: string | null
  meetingDate: CivilDate
  meetingCancelled: boolean
  noticeDueOn: CivilDate | null
  noticeSentOn: CivilDate | null
  boardDecidedOn: CivilDate | null
  authorizesRevocation: boolean | null
  officialAction: 'revoked' | 'not_revoked' | null
}

export interface PermitReviewPanelData {
  applicationId: string
  period: { clockId: string; dueOn: CivilDate; status: string; startEvent: string } | null
  open: {
    reviewId: string
    reviewedOn: CivilDate
    reportedOn: CivilDate | null
    hearing: ReviewHearingView | null
  } | null
  history: { result: ReviewRow['result']; reviewedOn: CivilDate }[]
  satisfied: { determinedOn: CivilDate; facts: string } | null
  meetings: { id: string; date: CivilDate }[]
  documents: DocumentChoice[]
  today: CivilDate
  canRecord: boolean
  canRecordBoard: boolean
}

function settled(hearing: HearingRow | undefined): boolean {
  if (hearing?.boardDecidedOn == null) return false
  return hearing.authorizesRevocation !== true || hearing.officialAction !== null
}

async function openReview(
  db: Db,
  review: ReviewRow | undefined,
  noticeKey: string | null,
): Promise<PermitReviewPanelData['open']> {
  if (review?.result !== 'not_compliant') return null
  const found = await hearingOf(db, review.id)
  if (settled(found?.hearing)) return null
  const hearing =
    found === null
      ? null
      : {
          meetingId: found.hearing.meetingId,
          noticeClockId: found.hearing.noticeClockId,
          meetingDate: found.meeting.meetingDate as CivilDate,
          meetingCancelled: found.meeting.status === 'cancelled',
          noticeDueOn: await noticeDueOf(db, review.applicationId, noticeKey),
          noticeSentOn: found.hearing.noticeSentOn as CivilDate | null,
          boardDecidedOn: found.hearing.boardDecidedOn as CivilDate | null,
          authorizesRevocation: found.hearing.authorizesRevocation,
          officialAction: found.hearing.officialAction,
        }
  return {
    reviewId: review.id,
    reviewedOn: review.reviewedOn as CivilDate,
    reportedOn: review.reportedOn as CivilDate | null,
    hearing,
  }
}

export async function loadPermitReviewPanel(
  db: Db,
  actor: Actor,
  applicationId: string,
  signal: AbortSignal,
): Promise<PermitReviewPanelData | null> {
  signal.throwIfAborted()
  const keys = recurringRuleKeys()
  if (keys.length === 0) return null
  const clock = await latestPeriod(db, applicationId, keys)
  const reviews = await reviewsOf(db, applicationId)
  if (clock === null && reviews.length === 0) return null
  const app = await loadApplicationContext(db, applicationId, signal)
  if (app === null) return null
  const latest = reviews.at(-1)
  const open = await openReview(db, latest, reviewNoticeRuleKey(app))
  const satisfiedRow = reviews.find((r) => r.result === 'permanently_satisfied')
  return {
    applicationId,
    period:
      clock === null
        ? null
        : {
            clockId: clock.id,
            dueOn: clock.currentDue as CivilDate,
            status: clock.status,
            startEvent: clock.startEvent,
          },
    open,
    history: reviews.map((r) => ({ result: r.result, reviewedOn: r.reviewedOn as CivilDate })),
    satisfied:
      satisfiedRow === undefined
        ? null
        : {
            determinedOn: satisfiedRow.reviewedOn as CivilDate,
            facts: satisfiedRow.satisfactionFacts ?? '',
          },
    meetings:
      open?.reportedOn == null
        ? []
        : await meetingsFrom(db, boardOfApplication(app), open.reportedOn),
    documents: await consentDocumentChoices(db, applicationId),
    today: await townToday(db, new Date(), signal),
    canRecord: await hasCapability(db, actor.userId, 'application.manage', signal),
    canRecordBoard: await hasCapability(db, actor.userId, 'board.record', signal),
  }
}
