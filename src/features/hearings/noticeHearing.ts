import { eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { boardMeetings, hearings, legislativeHearings } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { legislativeBoardOf } from '@/features/boards/legislativeBoard'
import { boardForKind } from '@/features/boards/townBoards'
import { hearingApplicationId } from '@/features/hearings/hearingApplication'
import type { HearingKind } from '@/features/hearings/hearings'

export interface NoticeHearing {
  applicationId: string
  boardId: string | null
  date: string
  startsAtMinute: number | null
  location: string | null
  kind: HearingKind
}

async function boardHearingOf(db: Db, setId: string): Promise<NoticeHearing | null> {
  const [row] = await db
    .select({ hearing: hearings, meeting: boardMeetings })
    .from(hearings)
    .innerJoin(boardMeetings, eq(boardMeetings.id, hearings.meetingId))
    .where(eq(hearings.noticeSetId, setId))
  if (row === undefined || row.hearing.caseKind !== 'application') return null
  return {
    applicationId: hearingApplicationId(row.hearing),
    boardId: row.meeting.boardId,
    date: row.meeting.meetingDate,
    startsAtMinute: row.meeting.startsAtMinute,
    location: row.meeting.location,
    kind: row.hearing.kind,
  }
}

async function legislativeHearingOf(
  db: Db,
  setId: string,
  signal: AbortSignal,
): Promise<NoticeHearing | null> {
  const [row] = await db
    .select()
    .from(legislativeHearings)
    .where(eq(legislativeHearings.noticeSetId, setId))
  if (row === undefined) return null
  const app = await loadApplicationContext(db, row.applicationId, signal)
  const kind = app === null ? null : legislativeBoardOf(app)
  const board = kind === null ? null : await boardForKind(db, kind, signal)
  return {
    applicationId: row.applicationId,
    boardId: board?.id ?? null,
    date: row.hearingOn,
    startsAtMinute: row.startsAtMinute,
    location: row.location,
    kind: 'public_hearing',
  }
}

export async function noticeHearingOf(
  db: Db,
  setId: string,
  signal: AbortSignal,
): Promise<NoticeHearing | null> {
  return (await boardHearingOf(db, setId)) ?? (await legislativeHearingOf(db, setId, signal))
}
