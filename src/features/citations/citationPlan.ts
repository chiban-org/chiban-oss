import { and, asc, desc, eq, gte, inArray, isNull, notInArray } from 'drizzle-orm'
import type { Db, DbOrTx } from '@/db/client'
import {
  boardMeetings,
  type CitationHearingRow,
  type CitationRow,
  type CitationWithDue,
  caseLinks,
  citationFinalOrders,
  citationHearings,
  citations,
  enforcementCases,
  type FinalOrderRow,
  violationFindings,
} from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { withResponseDue } from '@/features/citations/citationCase'
import { citationBoardName } from '@/features/citations/citationPdf'
import { packCitationRule } from '@/features/citations/citationRule'
import {
  type CitationStage,
  citationStageOf,
  citationStateLabel,
} from '@/features/citations/citationStage'
import { activeEnforcementBoard } from '@/features/citations/enforcementBoard'
import { entriesOfferedFor } from '@/features/citations/fineSchedule'
import { noticeStale } from '@/features/citations/hearingMeeting'
import type { CasePanelView } from '@/features/lifecycle/panel/casePanelView'
import { viewableCasePanel } from '@/features/lifecycle/panel/viewableCasePanel'
import { formatCivilDate } from '@/lib/formatDate'
import type { CivilDate } from '@/types/civilDate'

export type CasePlanHearing = CitationHearingRow & {
  meetingDate: CivilDate
  meetingStatus: 'scheduled' | 'cancelled'
  noticeStale: boolean
}

export interface CitationOfferChoice {
  findingId: string
  entryId: string
  label: string
}

export interface CaseCitationView {
  citation: CitationWithDue
  stage: CitationStage
  label: string
  panel: CasePanelView | null
  hearing: CasePlanHearing | null
  finalOrder: FinalOrderRow | null
}

export interface CasePlanCitation {
  offered: boolean
  entries: readonly CitationOfferChoice[]
  meetings: readonly { id: string; label: string }[]
  citation: CitationWithDue | null
  hearing: CasePlanHearing | null
  finalOrder: FinalOrderRow | null
  citations: readonly CaseCitationView[]
  boardName: string | null
}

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
    .where(
      and(
        eq(citationHearings.citationId, citationId),
        notInArray(citationHearings.status, ['moved', 'cancelled']),
      ),
    )
    .orderBy(desc(citationHearings.createdAt))
    .limit(1)
  if (row === undefined) return null
  return {
    ...row.hearing,
    meetingDate: row.meeting.meetingDate as CivilDate,
    meetingStatus: row.meeting.status,
    noticeStale: noticeStale(row.hearing, row.meeting),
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

export interface CitationPanelViewer {
  db: Db
  actor: Actor
  signal: AbortSignal
}

async function panelOf(
  viewer: CitationPanelViewer | undefined,
  citationId: string,
): Promise<CasePanelView | null> {
  if (viewer === undefined) return null
  const ref = { kind: 'citation' as const, id: citationId }
  const panel = await viewableCasePanel(viewer.db, ref, viewer.actor, viewer.signal)
  return panel === 'forbidden' ? null : panel
}

async function citationViews(
  db: DbOrTx,
  caseId: string,
  viewer?: CitationPanelViewer,
): Promise<CaseCitationView[]> {
  const rows = await db
    .select()
    .from(citations)
    .where(eq(citations.caseId, caseId))
    .orderBy(asc(citations.createdAt))
  const views: CaseCitationView[] = []
  for (const citation of rows) {
    views.push({
      citation: await withResponseDue(db, citation),
      stage: await citationStageOf(db, citation),
      label: citationStateLabel(citation),
      panel: await panelOf(viewer, citation.id),
      hearing: await hearingOf(db, citation.id),
      finalOrder: await liveOrderOf(db, citation.id),
    })
  }
  return views
}

export async function loadCasePlanCitations(
  db: DbOrTx,
  cases: readonly { caseId: string; createdAt: Date }[],
  today: CivilDate,
  signal: AbortSignal,
  viewer?: CitationPanelViewer,
): Promise<Map<string, CasePlanCitation>> {
  signal.throwIfAborted()
  const out = new Map<string, CasePlanCitation>()
  if (packCitationRule() === null || cases.length === 0) return out
  const boardName = await citationBoardName(db, signal)
  const meetings = await boardMeetingChoices(db, today, signal)
  for (const kase of cases) {
    const views = await citationViews(db, kase.caseId, viewer)
    const latest = views.filter((v) => v.stage !== 'withdrawn').at(-1)
    const entries = await offeredEntries(db, kase, today, signal)
    out.set(kase.caseId, {
      offered: entries.length > 0,
      entries,
      meetings,
      citation: latest?.citation ?? null,
      hearing: latest?.hearing ?? null,
      finalOrder: latest?.finalOrder ?? null,
      citations: views,
      boardName,
    })
  }
  return out
}

export async function citationOpenOn(db: DbOrTx, caseId: string): Promise<boolean> {
  if (packCitationRule() === null) return false
  const [open] = await db
    .select({ id: citations.id })
    .from(caseLinks)
    .innerJoin(citations, eq(citations.id, caseLinks.fromId))
    .where(
      and(
        eq(caseLinks.fromKind, 'citation'),
        eq(caseLinks.toKind, 'enforcement_case'),
        eq(caseLinks.toId, caseId),
        eq(citations.stateCategory, 'open'),
      ),
    )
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
  viewer?: CitationPanelViewer,
): Promise<Map<string, CasePlanCitation>> {
  if (packCitationRule() === null || caseIds.length === 0) return new Map()
  const rows = await db
    .select({ caseId: enforcementCases.id, createdAt: enforcementCases.createdAt })
    .from(enforcementCases)
    .where(inArray(enforcementCases.id, [...caseIds]))
  return await loadCasePlanCitations(db, rows, today, signal, viewer)
}
