import { and, asc, eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { boardMeetings, boards, hearings, type RecommendationRow } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import type { LegislativeWait } from '@/features/applications/workPlanLegislative'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { boardType } from '@/features/boards/boardFunctions'
import { boardOfApplication } from '@/features/boards/boardOf'
import { legislativeBoardOf } from '@/features/boards/legislativeBoard'
import { boardForKind } from '@/features/boards/townBoards'
import { noticePropertyLocation } from '@/features/notices/propertyLocation'
import { townToday } from '@/features/town/today'
import { formatCivilDate } from '@/lib/formatDate'
import type { CivilDate } from '@/types/civilDate'
import { type CouncilHearingNotices, loadCouncilHearingNotices } from './councilNotices'
import { type CouncilPanel, loadCouncilPanel } from './councilPanelView'
import { type CourtPanel, loadCourtPanel } from './courtPanelView'
import { commissionClocksOf } from './recommendationClocks'
import { latestRecommendation } from './recommendationRows'
import type { RecommendationResult } from './recommendationTypes'
import { loadReviewPanel, type ReviewPanel } from './reviewPanelView'

export interface MapAmendmentPanelData {
  applicationId: string
  canRecord: boolean
  recommendationText: string | null
  offersRecommendation: boolean
  offersForward: boolean
  hearings: { id: string; text: string }[]
  meetings: { id: string; text: string }[]
  today: CivilDate
  council: CouncilPanel
  review: ReviewPanel
  court: CourtPanel
  councilNotices: CouncilHearingNotices[]
  locationText: string | null
  legislativeWait: LegislativeWait | null
}

const RESULT_WORDS: Readonly<Record<RecommendationResult, string>> = {
  approve: 'recommended approval',
  approve_with_conditions: 'recommended approval with conditions',
  disapprove: 'recommended disapproval',
  tie: 'tied',
  none: 'sent the case forward without a recommendation',
}

const RECOMMENDING_SUBSTEPS: readonly (string | null)[] = ['hearing', 'tie']

export function recommendationText(row: RecommendationRow): string {
  const when = formatCivilDate(row.votedOn)
  if (row.result !== 'none') return `The commission ${RESULT_WORDS[row.result]} on ${when}.`
  const why = row.noneReason === 'tie_unbroken' ? 'the tie was not broken' : 'its time ran out'
  return `The case went forward without a recommendation on ${when}, because ${why}.`
}

async function heldHearings(db: Db, applicationId: string) {
  const rows = await db
    .select()
    .from(hearings)
    .where(and(eq(hearings.applicationId, applicationId), eq(hearings.status, 'held')))
  return rows.map((h) => ({
    id: h.id,
    text: `Hearing held ${formatCivilDate((h.heldOn ?? '') as CivilDate)}`,
  }))
}

async function boardMeetingChoices(db: Db, boardKind: string | null) {
  if (boardKind === null) return []
  const rows = await db
    .select({ id: boardMeetings.id, date: boardMeetings.meetingDate })
    .from(boardMeetings)
    .innerJoin(boards, eq(boards.id, boardMeetings.boardId))
    .where(and(eq(boards.kind, boardKind), eq(boardMeetings.status, 'scheduled')))
    .orderBy(asc(boardMeetings.meetingDate))
  return rows.map((m) => ({ id: m.id, text: formatCivilDate(m.date as CivilDate) }))
}

export async function loadMapAmendmentPanel(
  db: Db,
  actor: Actor,
  applicationId: string,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<MapAmendmentPanelData | null> {
  const app = await loadApplicationContext(db, applicationId, signal)
  const legislativeKind = app === null ? null : legislativeBoardOf(app)
  if (app === null || legislativeKind === null) return null
  const today = await townToday(db, now, signal)
  const latest = await latestRecommendation(db, applicationId)
  const canRecord = await hasCapability(db, actor.userId, 'board.record', signal)
  const forwarded = latest !== null && latest.result !== 'tie'
  const reviewing = app.state === 'under_review' && !forwarded
  const open = await commissionClocksOf(db, applicationId, ['running', 'overdue'])
  const review = await loadReviewPanel(db, applicationId, latest)
  const council = await loadCouncilPanel(db, applicationId, {
    forwarded,
    state: app.state,
    awaitingRequest: review.awaitingRequest,
  })
  const legislativeRow = await boardForKind(db, legislativeKind, signal)
  const waitingOnLegislature =
    forwarded && app.state === 'under_review' && council.actionText === null
  return {
    applicationId,
    canRecord,
    recommendationText: latest === null ? null : recommendationText(latest),
    offersRecommendation: reviewing && RECOMMENDING_SUBSTEPS.includes(app.substep),
    offersForward: reviewing && open.some((c) => c.currentDue < today),
    hearings: await heldHearings(db, applicationId),
    meetings: await boardMeetingChoices(db, boardOfApplication(app)),
    today,
    council,
    review,
    court: await loadCourtPanel(db, applicationId),
    councilNotices: await loadCouncilHearingNotices(db, applicationId, today, signal),
    locationText: (await noticePropertyLocation(db, applicationId)) || null,
    legislativeWait: waitingOnLegislature
      ? {
          boardName: legislativeRow?.name ?? boardType(legislativeKind).label,
          transmitted: !council.offersTransmittal,
          ...(review.awaitingRequest ? { awaitingReview: review.text ?? '' } : {}),
        }
      : null,
  }
}
