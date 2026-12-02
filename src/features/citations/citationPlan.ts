import { and, asc, desc, eq, gte, inArray, isNull, ne } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import {
  boardMeetings,
  type CitationHearingRow,
  type CitationRow,
  citationFinalOrders,
  citationHearings,
  citations,
  enforcementCases,
  type FinalOrderRow,
  violationFindings,
} from '@/db/schema'
import { citationBoardName } from '@/features/citations/citationPdf'
import { packCitationRule } from '@/features/citations/citationRule'
import { activeEnforcementBoard } from '@/features/citations/enforcementBoard'
import { entriesOfferedFor } from '@/features/citations/fineSchedule'
import { formatCivilDate } from '@/lib/formatDate'
import type { CivilDate } from '@/types/civilDate'

export type CasePlanHearing = CitationHearingRow & {
  meetingDate: CivilDate
  meetingStatus: 'scheduled' | 'cancelled'
}

export interface CitationOfferChoice {
  findingId: string
  entryId: string
  label: string
}

export interface CasePlanCitation {
  offered: boolean
  entries: readonly CitationOfferChoice[]
  meetings: readonly { id: string; label: string }[]
  citation: CitationRow | null
  hearing: CasePlanHearing | null
  finalOrder: FinalOrderRow | null
  boardName: string | null
}

const OPEN_STATUSES = ['issued', 'hearing_requested'] as const

async function offeredEntries(
  db: DbOrTx,
  kase: { caseId: string; createdAt: Date },
  today: CivilDate,
  signal: AbortSignal,
): Promise<CitationOfferChoice[]> {
  const findings = await db
    .select({ id: violationFindings.id, provisionKind: violationFindings.provisionKind })
    .from(violationFindings)
    .where(and(eq(violationFindings.caseId, kase.caseId), eq(violationFindings.status, 'open')))
  const choices: CitationOfferChoice[] = []
  for (const f of findings) {
    const entries = await entriesOfferedFor(
      db,
      { caseCreatedAt: kase.createdAt, provisionKind: f.provisionKind, on: today },
      signal,
    )
    for (const e of entries) {
      choices.push({ findingId: f.id, entryId: e.id, label: `${e.ordinanceSection}, ${e.label}` })
    }
  }
  return choices
}

async function boardMeetingChoices(
  db: DbOrTx,
  today: CivilDate,
  signal: AbortSignal,
): Promise<{ id: string; label: string }[]> {
  const board = await activeEnforcementBoard(db, signal)
  if (board === null) return []
  const rows = await db
    .select({ id: boardMeetings.id, meetingDate: boardMeetings.meetingDate })
    .from(boardMeetings)
    .where(
      and(
        eq(boardMeetings.boardId, board.id),
        eq(boardMeetings.status, 'scheduled'),
        gte(boardMeetings.meetingDate, today),
      ),
    )
    .orderBy(asc(boardMeetings.meetingDate))
  return rows.map((r) => ({ id: r.id, label: `${board.name}, ${formatCivilDate(r.meetingDate)}` }))
}

async function hearingOf(db: DbOrTx, citationId: string): Promise<CasePlanHearing | null> {
  const [row] = await db
    .select({ hearing: citationHearings, meeting: boardMeetings })
    .from(citationHearings)
    .innerJoin(boardMeetings, eq(boardMeetings.id, citationHearings.meetingId))
    .where(and(eq(citationHearings.citationId, citationId), ne(citationHearings.status, 'moved')))
    .orderBy(desc(citationHearings.createdAt))
    .limit(1)
  if (row === undefined) return null
  return {
    ...row.hearing,
    meetingDate: row.meeting.meetingDate as CivilDate,
    meetingStatus: row.meeting.status,
  }
}

async function liveOrderOf(db: DbOrTx, citationId: string): Promise<FinalOrderRow | null> {
  const [row] = await db
    .select()
    .from(citationFinalOrders)
    .where(
      and(eq(citationFinalOrders.citationId, citationId), isNull(citationFinalOrders.supersededAt)),
    )
  return row ?? null
}

export async function loadCasePlanCitations(
  db: DbOrTx,
  cases: readonly { caseId: string; createdAt: Date }[],
  today: CivilDate,
  signal: AbortSignal,
): Promise<Map<string, CasePlanCitation>> {
  signal.throwIfAborted()
  const out = new Map<string, CasePlanCitation>()
  if (packCitationRule() === null || cases.length === 0) return out
  const boardName = await citationBoardName(db, signal)
  const meetings = await boardMeetingChoices(db, today, signal)
  for (const kase of cases) {
    const [citation] = await db
      .select()
      .from(citations)
      .where(and(eq(citations.caseId, kase.caseId), ne(citations.status, 'withdrawn')))
      .orderBy(desc(citations.createdAt))
      .limit(1)
    const entries = await offeredEntries(db, kase, today, signal)
    out.set(kase.caseId, {
      offered: entries.length > 0,
      entries,
      meetings,
      citation: citation ?? null,
      hearing: citation === undefined ? null : await hearingOf(db, citation.id),
      finalOrder: citation === undefined ? null : await liveOrderOf(db, citation.id),
      boardName,
    })
  }
  return out
}

export async function citationOpenOn(db: DbOrTx, caseId: string): Promise<boolean> {
  if (packCitationRule() === null) return false
  const [open] = await db
    .select({ id: citations.id })
    .from(citations)
    .where(and(eq(citations.caseId, caseId), inArray(citations.status, OPEN_STATUSES)))
    .limit(1)
  if (open !== undefined) return true
  const [unnoticed] = await db
    .select({ id: citationFinalOrders.id })
    .from(citationFinalOrders)
    .innerJoin(citations, eq(citations.id, citationFinalOrders.citationId))
    .where(
      and(
        eq(citations.caseId, caseId),
        isNull(citationFinalOrders.supersededAt),
        isNull(citationFinalOrders.noticeSentOn),
      ),
    )
    .limit(1)
  return unnoticed !== undefined
}

export async function casePlanCitationsById(
  db: DbOrTx,
  caseIds: readonly string[],
  today: CivilDate,
  signal: AbortSignal,
): Promise<Map<string, CasePlanCitation>> {
  if (packCitationRule() === null || caseIds.length === 0) return new Map()
  const rows = await db
    .select({ caseId: enforcementCases.id, createdAt: enforcementCases.createdAt })
    .from(enforcementCases)
    .where(inArray(enforcementCases.id, [...caseIds]))
  return await loadCasePlanCitations(db, rows, today, signal)
}
