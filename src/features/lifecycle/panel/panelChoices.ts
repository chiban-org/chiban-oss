import { and, asc, eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { boardMeetings, boards, hearings, legislativeHearings } from '@/db/schema'
import { servesApplication } from '@/features/hearings/caseOwner'
import { formatCivilDate } from '@/lib/formatDate'

export interface PanelChoice {
  value: string
  label: string
}

export interface PanelChoices {
  heldHearings: PanelChoice[]
  heldLegislativeHearings: PanelChoice[]
  meetings: PanelChoice[]
}

export async function loadPanelChoices(
  db: DbOrTx,
  applicationId: string,
  boardKind: string | null,
): Promise<PanelChoices> {
  const held = await db
    .select()
    .from(hearings)
    .where(and(await servesApplication(db, applicationId), eq(hearings.status, 'held')))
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
  }
}
