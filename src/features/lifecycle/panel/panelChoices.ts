import { and, asc, eq, inArray, isNull, ne } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import {
  boardMeetings,
  boards,
  documents,
  hearings,
  legislativeHearings,
  parcels,
} from '@/db/schema'
import { areaKindOf } from '@/features/areas/parcelAreas'
import { servesApplication } from '@/features/hearings/caseOwner'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { caseParcels } from '@/features/lifecycle/facts/vocabulary/ownerConsent'
import { caseDocumentRecord } from '@/features/lifecycle/store/caseRow'
import { electableAreas } from '@/features/lifecycle/vocabulary/caseFacts/areaElectionStep'
import { displayIdsFor } from '@/features/parcels/displayId'
import { formatCivilDate } from '@/lib/formatDate'
import type { CivilDate } from '@/types/civilDate'

export interface PanelChoice {
  value: string
  label: string
}

export interface PanelChoices {
  heldHearings: PanelChoice[]
  heldLegislativeHearings: PanelChoice[]
  meetings: PanelChoice[]
  caseDocuments: PanelChoice[]
  caseParcels: PanelChoice[]
  electableAreas: PanelChoice[]
}

export interface ChoiceScope {
  on: CivilDate
  signal: AbortSignal
  stepTypes: ReadonlySet<string>
}

async function caseParcelsOf(db: DbOrTx, ref: CaseRef, signal: AbortSignal) {
  const ids = await caseParcels(db, ref, signal)
  if (ids.length === 0) return []
  const rows = await db
    .select({ id: parcels.id, address: parcels.siteAddress })
    .from(parcels)
    .where(inArray(parcels.id, ids))
  const display = await displayIdsFor(db, ids)
  return ids.map((id) => {
    const address = rows.find((r) => r.id === id)?.address ?? 'Address not on file'
    const shown = display.get(id) ?? ''
    return { value: id, label: shown === '' ? address : `${address}, parcel ${shown}` }
  })
}

async function electableAreasOf(db: DbOrTx, ref: CaseRef, on: CivilDate) {
  return (await electableAreas(db, ref, on)).map((key) => ({
    value: key,
    label: areaKindOf(key)?.label ?? key,
  }))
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
  scope: ChoiceScope,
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
    caseParcels: scope.stepTypes.has('owner_consent')
      ? await caseParcelsOf(db, ref, scope.signal)
      : [],
    electableAreas: scope.stepTypes.has('area_election')
      ? await electableAreasOf(db, ref, scope.on)
      : [],
  }
}
