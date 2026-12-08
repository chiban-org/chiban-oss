import { asc, eq } from 'drizzle-orm'
import type { GraphNode } from '@/components/appeals/AppealGraph'
import type { Db } from '@/db/client'
import { boardDecisions, boardMeetings, hearings } from '@/db/schema'
import { packWaitsForFinalApproval } from '@/features/appeals/projectFinality'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { boardAcceptanceStep } from '@/features/boards/acceptanceStep'
import { boardOfApplication } from '@/features/boards/boardOf'
import { legislativeBoardOf } from '@/features/boards/legislativeBoard'
import { type MeetingEligibility, meetingEligibility } from '@/features/boards/meetingEligibility'
import { boardForKind } from '@/features/boards/townBoards'
import { earliestDecisionDate } from '@/features/decisions/decisionVenue'
import { toGraphNodes } from '@/features/decisions/decisionView'
import {
  classificationOfApplication,
  hearingIsOptional,
} from '@/features/decisions/hearingOptional'
import { OUTCOME_LABELS } from '@/features/decisions/labels'
import { decidingSlotBoardId } from '@/features/decisions/meetingDecider'
import { seatedMemberNames } from '@/features/decisions/seatedVoters'
import {
  loadSignificanceQuestion,
  type SignificanceQuestion,
} from '@/features/decisions/significance'
import { type BoardVoteChoices, boardVoteChoices } from '@/features/decisions/voteChoices'
import { servesApplication } from '@/features/hearings/caseOwner'
import { hearingBoardByFact } from '@/features/hearings/hearingAuthority'
import { HEARING_KIND_LABELS } from '@/features/hearings/labels'
import { hearingText, loadApplicationAppealNodes } from '@/features/hearings/views'
import { isFiledIntake } from '@/features/lifecycle/applicationStanding'
import { isTerminalCategory } from '@/features/lifecycle/runner/categories'
import { type TrcDepartmentSummary, trcSummary } from '@/features/reviews/trcSummary'
import { townToday } from '@/features/town/today'
import { formatCivilDate } from '@/lib/formatDate'
import type { CivilDate } from '@/types/civilDate'

export interface NoHearingDecisionForm {
  meetings: { id: string; text: string }[]
  seatedMembers: string[]
  today: string
  offerFinalApproval: boolean
  significanceQuestion?: SignificanceQuestion | null
  vote?: BoardVoteChoices
}

export interface ApplicationHearingsPanel {
  applicationId: string
  canRecord: boolean
  canMove: boolean
  canRoute: boolean
  canSchedule: boolean
  scheduleMeetings: ({ id: string; date: string; text: string } & MeetingEligibility)[]
  scheduleKinds: [string, string][]
  hearings: { id: string; text: string; held: boolean }[]
  decisions: { id: string; text: string }[]
  noHearing: NoHearingDecisionForm | null
  graph: GraphNode[]
  trc: TrcDepartmentSummary[]
}

async function noHearingForm(
  db: Db,
  app: ApplicationContext,
  ctx: {
    boardId: string | null
    meetings: { id: string; meetingDate: string; status: string }[]
    today: CivilDate
    decisions: { outcome: string }[]
    signal: AbortSignal
  },
): Promise<NoHearingDecisionForm | null> {
  if (!hearingIsOptional(classificationOfApplication(app)) || app.stateCategory !== 'open')
    return null
  if (ctx.boardId === null) return null
  if (ctx.decisions.some((d) => d.outcome !== 'rehearing_granted')) return null
  const earliest = earliestDecisionDate(app)
  const past = ctx.meetings.filter(
    (m) =>
      m.status === 'scheduled' &&
      m.meetingDate <= ctx.today &&
      (earliest === null || m.meetingDate >= earliest),
  )
  return {
    meetings: past.map((m) => ({ id: m.id, text: formatCivilDate(m.meetingDate) })).reverse(),
    seatedMembers: await seatedMemberNames(db, ctx.boardId, ctx.today),
    today: ctx.today,
    offerFinalApproval: packWaitsForFinalApproval(),
    significanceQuestion: await loadSignificanceQuestion(db, app, ctx.signal),
    vote: await boardVoteChoices(db, app.id, ctx.signal),
  }
}

async function meetingsOf(db: Db, boardId: string | null) {
  if (boardId === null) return []
  return await db
    .select()
    .from(boardMeetings)
    .where(eq(boardMeetings.boardId, boardId))
    .orderBy(asc(boardMeetings.meetingDate))
}

type Meeting = Awaited<ReturnType<typeof meetingsOf>>[number]

async function hearingBoardOf(
  db: Db,
  app: ApplicationContext,
  classified: { kind: string; row: { id: string } | null; meetings: Meeting[] },
  signal: AbortSignal,
): Promise<{ boardId: string; meetings: Meeting[] }> {
  const kind = await hearingBoardByFact(db, app, signal)
  if (kind === null || kind === classified.kind) {
    return { boardId: classified.row?.id ?? '', meetings: classified.meetings }
  }
  const row = await boardForKind(db, kind, signal)
  return { boardId: row?.id ?? '', meetings: await meetingsOf(db, row?.id ?? null) }
}

async function decidingBoardOf(
  db: Db,
  app: ApplicationContext,
  classified: { row: { id: string } | null; meetings: Meeting[] },
): Promise<{ boardId: string | null; meetings: Meeting[] }> {
  const slotBoard = await decidingSlotBoardId(db, app)
  if (slotBoard === null || slotBoard === classified.row?.id) {
    return { boardId: classified.row?.id ?? null, meetings: classified.meetings }
  }
  return { boardId: slotBoard, meetings: await meetingsOf(db, slotBoard) }
}

export async function loadApplicationHearingsPanel(
  db: Db,
  actor: Actor,
  applicationId: string,
  signal: AbortSignal,
): Promise<ApplicationHearingsPanel | null> {
  signal.throwIfAborted()
  const app = await loadApplicationContext(db, applicationId, signal)
  if (app === null) return null
  const boardKind = boardOfApplication(app)
  if (boardKind === null) return null
  const boardRow = await boardForKind(db, boardKind, signal)
  const canRecord = await hasCapability(db, actor.userId, 'board.record', signal)
  if (!canRecord) return null
  const finished = isTerminalCategory(app.stateCategory)
  const canRoute = !finished && (await hasCapability(db, actor.userId, 'review.assign', signal))
  const today = await townToday(db, new Date(), signal)
  const meetings = await meetingsOf(db, boardRow?.id ?? null)
  const hearing = await hearingBoardOf(
    db,
    app,
    { kind: boardKind, row: boardRow, meetings },
    signal,
  )
  const held = await db
    .select({ hearing: hearings, meeting: boardMeetings })
    .from(hearings)
    .innerJoin(boardMeetings, eq(boardMeetings.id, hearings.meetingId))
    .where(servesApplication(applicationId))
    .orderBy(asc(boardMeetings.meetingDate))
  const decisions = await db
    .select()
    .from(boardDecisions)
    .where(eq(boardDecisions.applicationId, applicationId))
    .orderBy(asc(boardDecisions.votedOn))
  const summary = await trcSummary(db, actor, applicationId, signal)
  const eligible = await meetingEligibility(db, app, hearing.boardId, today, signal)
  const step = boardAcceptanceStep(app)
  const filedIntake = isFiledIntake(app)
  const awaitsStaffAcceptance = filedIntake && step === 'staff'
  const kinds: [string, string][] =
    filedIntake && step === 'board_vote'
      ? [['submission_and_hearing', HEARING_KIND_LABELS.submission_and_hearing]]
      : [
          ['public_hearing', HEARING_KIND_LABELS.public_hearing],
          ['rehearing', HEARING_KIND_LABELS.rehearing],
        ]
  const deciding = await decidingBoardOf(db, app, { row: boardRow, meetings })
  const noHearing = await noHearingForm(db, app, {
    boardId: deciding.boardId,
    meetings: deciding.meetings,
    today,
    decisions,
    signal,
  })
  return {
    applicationId,
    canRecord,
    canMove: legislativeBoardOf(app) !== null,
    canRoute,
    canSchedule: !finished && !awaitsStaffAcceptance,
    scheduleMeetings: hearing.meetings
      .filter((m) => m.status === 'scheduled' && m.meetingDate >= today)
      .map((m) => ({
        id: m.id,
        date: m.meetingDate,
        text: formatCivilDate(m.meetingDate),
        ...eligible(m),
      })),
    scheduleKinds: kinds,
    hearings: held.map(({ hearing, meeting }) => ({
      id: hearing.id,
      text: hearingText(hearing.kind, meeting.meetingDate, hearing.status),
      held: hearing.status === 'held',
    })),
    decisions: decisions.map((d) => ({
      id: d.id,
      text: `${OUTCOME_LABELS[d.outcome]}, voted ${formatCivilDate(d.votedOn)}`,
    })),
    noHearing,
    graph: await toGraphNodes(db, await loadApplicationAppealNodes(db, applicationId), signal),
    trc: summary.ok ? summary.value : [],
  }
}
