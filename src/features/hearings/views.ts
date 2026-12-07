import { asc, eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { appealNodes, boardDecisions, boardMeetings, hearings } from '@/db/schema'
import { loadGraphNodeRows } from '@/features/appeals/graphNodeRows'
import { packWaitsForFinalApproval } from '@/features/appeals/projectFinality'
import { loadApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { boardLabel, getBoard } from '@/features/boards/townBoards'
import { OUTCOME_LABELS } from '@/features/decisions/labels'
import { seatedMemberNames } from '@/features/decisions/seatedVoters'
import {
  loadSignificanceQuestion,
  type SignificanceQuestion,
} from '@/features/decisions/significance'
import { hearingMembers } from '@/features/hearings/hearingMembers'
import { hearingSubject } from '@/features/hearings/hearingSubject'
import { HEARING_KIND_LABELS } from '@/features/hearings/labels'
import { loadNoticeWork, type NoticeWork } from '@/features/notices/noticeWork'
import { getTownSettings } from '@/features/town/settings'
import { townToday } from '@/features/town/today'
import { formatCivilDate } from '@/lib/formatDate'
import { type CivilDate, todayInTimeZone } from '@/types/civilDate'

export const HEARING_STATUS_LABELS = {
  scheduled: 'Scheduled',
  held: 'Held',
  continued: 'Continued',
  cancelled: 'Cancelled',
} as const

export function hearingText(
  kind: keyof typeof HEARING_KIND_LABELS,
  meetingDate: string,
  status: keyof typeof HEARING_STATUS_LABELS,
): string {
  return `${HEARING_KIND_LABELS[kind]}, ${formatCivilDate(meetingDate)}. ${HEARING_STATUS_LABELS[status]}.`
}

export interface ContinuationLink {
  hearingId: string
  dateText: string
}

export interface HearingView extends NoticeWork {
  hearingId: string
  subject: string
  members: { applicationId: string; label: string }[]
  decisionChoices: { applicationId: string; label: string }[]
  applicationNumber: string
  typeLabel: string
  boardName: string
  meetingId: string
  meetingText: string
  kindText: string
  statusText: string
  status: keyof typeof HEARING_STATUS_LABELS
  continuedFrom: ContinuationLink | null
  continuedTo: ContinuationLink | null
  announcedDetails: string | null
  noticeRequired: boolean
  noticedOn: string | null
  decision: { decisionId: string; text: string } | null
  otherMeetings: { id: string; text: string }[]
  noticeSetId: string
  defaultHeldOn: string
  defaultVotedOn: string
  seatedMembers: string[]
  offerFinalApproval: boolean
  significanceQuestion: SignificanceQuestion | null
}

export async function timeZoneOf(db: Db, signal: AbortSignal): Promise<string> {
  const town = await getTownSettings(db, signal)
  return town.ok ? town.value.timeZone : 'America/New_York'
}

async function continuationOf(db: Db, hearingId: string | null): Promise<ContinuationLink | null> {
  if (hearingId === null) return null
  const [row] = await db
    .select({ id: hearings.id, date: boardMeetings.meetingDate })
    .from(hearings)
    .innerJoin(boardMeetings, eq(boardMeetings.id, hearings.meetingId))
    .where(eq(hearings.id, hearingId))
  return row === undefined ? null : { hearingId: row.id, dateText: formatCivilDate(row.date) }
}

async function continuedToOf(db: Db, hearingId: string): Promise<ContinuationLink | null> {
  const [row] = await db
    .select({ id: hearings.id })
    .from(hearings)
    .where(eq(hearings.continuedFrom, hearingId))
    .orderBy(asc(hearings.createdAt))
    .limit(1)
  return row === undefined ? null : await continuationOf(db, row.id)
}

export async function loadHearingView(
  db: Db,
  actor: Actor,
  hearingId: string,
  signal: AbortSignal,
): Promise<HearingView | null> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return null
  const [row] = await db
    .select({ hearing: hearings, meeting: boardMeetings })
    .from(hearings)
    .innerJoin(boardMeetings, eq(boardMeetings.id, hearings.meetingId))
    .where(eq(hearings.id, hearingId))
  if (row === undefined) return null
  const members = await hearingMembers(db, row.hearing, signal)
  const first = members[0]
  const app =
    first === undefined ? null : await loadApplicationContext(db, first.applicationId, signal)
  if (app === null) return null
  const ownedByApplication = row.hearing.caseKind === 'application'
  const today = await townToday(db, new Date(), signal)
  const board = await getBoard(db, row.meeting.boardId)
  const zone = await timeZoneOf(db, signal)
  const [decision] = ownedByApplication
    ? await db.select().from(boardDecisions).where(eq(boardDecisions.hearingId, hearingId))
    : []
  const upcoming = await db
    .select()
    .from(boardMeetings)
    .where(eq(boardMeetings.boardId, row.meeting.boardId))
    .orderBy(asc(boardMeetings.meetingDate))
  const work = await loadNoticeWork(
    db,
    {
      applicationId: app.id,
      setId: row.hearing.noticeSetId,
      hearingOn: (row.hearing.heldOn ?? row.meeting.meetingDate) as CivilDate,
      held: row.hearing.status === 'held',
      today,
    },
    signal,
  )
  return {
    ...work,
    hearingId,
    subject: await hearingSubject(db, row.hearing, signal),
    members: members.map(({ applicationId, label }) => ({ applicationId, label })),
    decisionChoices: members
      .filter((m) => !m.decided)
      .map(({ applicationId, label }) => ({ applicationId, label })),
    applicationNumber: app.number,
    typeLabel: app.typeBody.label,
    boardName: board === null ? '' : boardLabel(board),
    meetingId: row.meeting.id,
    meetingText: formatCivilDate(row.meeting.meetingDate),
    kindText: HEARING_KIND_LABELS[row.hearing.kind],
    statusText: HEARING_STATUS_LABELS[row.hearing.status],
    status: row.hearing.status,
    continuedFrom: await continuationOf(db, row.hearing.continuedFrom),
    continuedTo: await continuedToOf(db, hearingId),
    announcedDetails:
      row.hearing.continuationAnnounced === true ? (row.hearing.announcedDetails ?? '') : null,
    noticeRequired:
      row.hearing.continuedFrom !== null && row.hearing.continuationAnnounced !== true,
    noticedOn:
      row.hearing.properlyNoticedAt === null
        ? null
        : formatCivilDate(todayInTimeZone(zone, row.hearing.properlyNoticedAt)),
    decision:
      decision === undefined
        ? null
        : {
            decisionId: decision.id,
            text: `${OUTCOME_LABELS[decision.outcome]}, voted ${formatCivilDate(decision.votedOn)}`,
          },
    otherMeetings: upcoming
      .filter((m) => m.status === 'scheduled' && m.meetingDate > row.meeting.meetingDate)
      .map((m) => ({ id: m.id, text: formatCivilDate(m.meetingDate) })),
    noticeSetId: row.hearing.noticeSetId,
    defaultHeldOn: row.meeting.meetingDate,
    defaultVotedOn: row.hearing.heldOn ?? row.meeting.meetingDate,
    seatedMembers: await seatedMemberNames(
      db,
      row.meeting.boardId,
      (row.hearing.heldOn ?? row.meeting.meetingDate) as CivilDate,
    ),
    offerFinalApproval: packWaitsForFinalApproval(),
    significanceQuestion: ownedByApplication
      ? await loadSignificanceQuestion(db, app, signal)
      : null,
  }
}

export async function loadApplicationAppealNodes(db: Db, applicationId: string) {
  return await loadGraphNodeRows(db, applicationId)
}
