import { and, asc, eq, notInArray } from 'drizzle-orm'
import type { Db, DbOrTx, Tx } from '@/db/client'
import {
  boardMeetings,
  type CitationRow,
  citationHearings,
  citations,
  enforcementCases,
} from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { moveCitation } from '@/features/citations/citationCase'
import { citationClocks, citationRuleAt, packCitationRule } from '@/features/citations/citationRule'
import { citationStageOf } from '@/features/citations/citationStage'
import { activeEnforcementBoard } from '@/features/citations/enforcementBoard'
import { lockCitationThenHearing } from '@/features/citations/hearingLock'
import { noticeStale } from '@/features/citations/hearingMeeting'
import { deliveryProblem, type NoticeDelivery } from '@/features/citations/noticeDelivery'
import { computeSubjectDue } from '@/features/clocks/subjectDue'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { loadPack } from '@/features/packs/loadPack'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type ScheduleCitationHearingError =
  | 'forbidden'
  | 'not_found'
  | 'no_hearing_requested'
  | 'not_enforcement_board'
  | 'meeting_cancelled'
  | 'notice_window_passed'

async function lockCitation(tx: Tx, id: string): Promise<CitationRow | null> {
  const [row] = await tx.select().from(citations).where(eq(citations.id, id)).for('update')
  return row ?? null
}

async function noticeDueFor(
  tx: Tx,
  citation: CitationRow,
  meetingDate: CivilDate,
  signal: AbortSignal,
) {
  const pack = loadPack()
  const { hearingNotice } = citationClocks(
    pack,
    citationRuleAt(citation.ruleKey, citation.ruleVersion),
  )
  return computeSubjectDue(hearingNotice, meetingDate, {
    calendar: await loadTownCalendar(tx, signal),
    packVersion: pack.version,
  })
}

export async function scheduleCitationHearing(
  db: Db,
  actor: Actor,
  input: { citationId: string; meetingId: string },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ hearingId: string; noticeDue: CivilDate }, ScheduleCitationHearingError>> {
  signal.throwIfAborted()
  if (!(await requireCapability(db, actor.userId, 'enforcement.manage', signal)).ok) {
    return err('forbidden')
  }
  return await transactionResult(db, async (tx: Tx) => {
    await lockClosuresShared(tx)
    const citation = await lockCitation(tx, input.citationId)
    if (citation === null) return err('not_found')
    if ((await citationStageOf(tx, citation)) !== 'awaiting_hearing') {
      return err('no_hearing_requested')
    }
    const [meeting] = await tx
      .select()
      .from(boardMeetings)
      .where(eq(boardMeetings.id, input.meetingId))
    if (meeting === undefined) return err('not_found')
    const board = await activeEnforcementBoard(tx, signal)
    if (board === null || meeting.boardId !== board.id) return err('not_enforcement_board')
    if (meeting.status === 'cancelled') return err('meeting_cancelled')
    const noticeDue = await noticeDueFor(tx, citation, meeting.meetingDate as CivilDate, signal)
    const today = await townToday(tx, now, signal)
    if (noticeDue.due < today) return err('notice_window_passed')
    const scheduling = { citationId: citation.id, purpose: 'schedule_hearing' as const }
    const moved = await moveCitation(
      tx,
      actor,
      { ...scheduling, effectiveOn: today },
      { signal, now },
    )
    await tx
      .update(citationHearings)
      .set({ status: 'moved' })
      .where(
        and(eq(citationHearings.citationId, citation.id), eq(citationHearings.status, 'scheduled')),
      )
    const [row] = await tx
      .insert(citationHearings)
      .values({
        citationId: citation.id,
        meetingId: meeting.id,
        noticeDue,
        scheduledBy: actor.userId,
        caseTransitionId: moved.transitionId,
      })
      .returning({ id: citationHearings.id })
    const hearingId = row?.id ?? ''
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'enforcement.citation_hearing_scheduled',
        entityType: 'citation_hearing',
        entityId: hearingId,
        after: { citationId: citation.id, meetingId: meeting.id, noticeDue: noticeDue.due },
      },
      signal,
    )
    return ok({ hearingId, noticeDue: noticeDue.due })
  })
}

export type HearingNoticeError =
  | 'forbidden'
  | 'not_found'
  | 'not_scheduled'
  | 'future_date'
  | 'already_recorded'
  | 'not_awaiting_hearing'
  | 'resident_not_confirmed'

export async function recordCitationHearingNotice(
  db: Db,
  actor: Actor,
  input: { hearingId: string; sentOn: CivilDate } & NoticeDelivery,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ timely: boolean }, HearingNoticeError>> {
  signal.throwIfAborted()
  if (!(await requireCapability(db, actor.userId, 'enforcement.manage', signal)).ok) {
    return err('forbidden')
  }
  return await transactionResult(db, async (tx: Tx) => {
    await lockClosuresShared(tx)
    const locked = await lockCitationThenHearing(tx, input.hearingId)
    if (locked === null) return err('not_found')
    const { hearing, citation } = locked
    if ((await citationStageOf(tx, citation)) !== 'awaiting_hearing') {
      return err('not_awaiting_hearing')
    }
    if (hearing.status !== 'scheduled') return err('not_scheduled')
    if (input.sentOn > (await townToday(tx, now, signal))) return err('future_date')
    const [meeting] = await tx
      .select()
      .from(boardMeetings)
      .where(eq(boardMeetings.id, hearing.meetingId))
    if (meeting === undefined) return err('not_found')
    if (hearing.noticeSentOn !== null && !noticeStale(hearing, meeting)) {
      return err('already_recorded')
    }
    const delivery = deliveryProblem(input)
    if (delivery !== null) return err(delivery)
    await tx
      .update(citationHearings)
      .set({
        noticeSentOn: input.sentOn,
        noticeMethod: input.method,
        noticedStartsAtMinute: meeting.startsAtMinute,
        noticedLocation: meeting.location,
      })
      .where(eq(citationHearings.id, hearing.id))
    const timely = input.sentOn <= hearing.noticeDue.due
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'enforcement.citation_hearing_noticed',
        entityType: 'citation_hearing',
        entityId: hearing.id,
        after: { sentOn: input.sentOn, method: input.method, timely },
      },
      signal,
    )
    return ok({ timely })
  })
}

const HIDDEN_HEARINGS = ['moved', 'cancelled'] as const

export interface MeetingCitationHearing {
  citationNumber: string
  caseId: string
  caseNumber: string
  status: 'scheduled' | 'held'
}

export async function meetingCitationHearings(
  db: DbOrTx,
  meetingId: string,
  signal: AbortSignal,
): Promise<MeetingCitationHearing[]> {
  signal.throwIfAborted()
  if (packCitationRule() === null) return []
  const rows = await db
    .select({
      citationNumber: citations.number,
      caseId: enforcementCases.id,
      caseNumber: enforcementCases.number,
      status: citationHearings.status,
    })
    .from(citationHearings)
    .innerJoin(citations, eq(citations.id, citationHearings.citationId))
    .innerJoin(enforcementCases, eq(enforcementCases.id, citations.caseId))
    .where(
      and(
        eq(citationHearings.meetingId, meetingId),
        notInArray(citationHearings.status, [...HIDDEN_HEARINGS]),
      ),
    )
    .orderBy(asc(citationHearings.createdAt))
  return rows.map((r) => ({ ...r, status: r.status === 'held' ? 'held' : 'scheduled' }))
}
