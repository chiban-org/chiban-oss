import { and, asc, eq, isNull, ne } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { boardMeetings, boards, documents, hearings, legislativeHearings } from '@/db/schema'
import { servesApplication } from '@/features/hearings/caseOwner'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { caseDocumentRecord } from '@/features/lifecycle/store/caseRow'
import { formatCivilDate } from '@/lib/formatDate'

export interface PanelChoice {
  value: string
  label: string
}

export interface PanelChoices {
  heldHearings: PanelChoice[]
  heldLegislativeHearings: PanelChoice[]
  meetings: PanelChoice[]
  caseDocuments: PanelChoice[]
}

async function caseDocumentsOf(db: DbOrTx, ref: CaseRef): Promise<PanelChoice[]> {
  const record =
    ref.kind === 'application'
      ? { kind: 'application', id: ref.id }
      : await caseDocumentRecord(db, ref)
  if (record === null) return []
  const rows = await db
    .select({ id: documents.id, title: documents.title })
    .from(documents)
    .where(
      and(
        eq(documents.recordKind, record.kind),
        eq(documents.recordId, record.id),
        isNull(documents.supersededBy),
        isNull(documents.disposedAt),
        ne(documents.docKind, 'application_snapshot'),
      ),
    )
    .orderBy(asc(documents.seq))
  return rows.map((d) => ({ value: d.id, label: d.title }))
}

export async function loadPanelChoices(
  db: DbOrTx,
  ref: CaseRef,
  boardKind: string | null,
): Promise<PanelChoices> {
  const applicationId = ref.id
  const held = await db
    .select()
    .from(hearings)
    .where(and(servesApplication(applicationId), eq(hearings.status, 'held')))
    .orderBy(asc(hearings.heldOn))
  const legislative = await db
    .select()
    .from(legislativeHearings)
    .where(
      and(
        eq(legislativeHearings.applicationId, applicationId),
        eq(legislativeHearings.status, 'held'),
      ),
    )
    .orderBy(asc(legislativeHearings.heldOn))
  const meetings =
    boardKind === null
      ? []
      : await db
          .select({ id: boardMeetings.id, date: boardMeetings.meetingDate })
          .from(boardMeetings)
          .innerJoin(boards, eq(boards.id, boardMeetings.boardId))
          .where(and(eq(boards.kind, boardKind), eq(boardMeetings.status, 'scheduled')))
          .orderBy(asc(boardMeetings.meetingDate))
  return {
    heldHearings: held.map((h) => ({
      value: h.id,
      label: `Hearing held ${formatCivilDate(h.heldOn ?? '')}`,
    })),
    heldLegislativeHearings: legislative.map((h) => ({
      value: h.id,
      label: `Council hearing held ${formatCivilDate(h.heldOn ?? h.hearingOn)}`,
    })),
    meetings: meetings.map((m) => ({ value: m.id, label: formatCivilDate(m.date) })),
    caseDocuments: await caseDocumentsOf(db, ref),
  }
}
