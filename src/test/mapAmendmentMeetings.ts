import { and, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { boardMeetings, boards } from '@/db/schema'
import { scheduleMeetings } from '@/test/boardFixtures'
import type { MapAmendmentWorld } from '@/test/mapAmendmentFixtures'

export async function landBoardMeeting(db: Db, date: string): Promise<string> {
  const [row] = await db
    .select({ id: boardMeetings.id })
    .from(boardMeetings)
    .innerJoin(boards, eq(boards.id, boardMeetings.boardId))
    .where(and(eq(boards.kind, 'land_board'), eq(boardMeetings.meetingDate, date)))
  if (row === undefined) throw new AppError(ErrorIds.DB_INVARIANT, `no land board meeting ${date}`)
  return row.id
}

export async function landBoardMeetingOn(
  db: Db,
  world: MapAmendmentWorld,
  date: string,
): Promise<string> {
  const [row] = await db
    .select({ id: boardMeetings.id })
    .from(boardMeetings)
    .innerJoin(boards, eq(boards.id, boardMeetings.boardId))
    .where(and(eq(boards.kind, 'land_board'), eq(boardMeetings.meetingDate, date)))
  if (row !== undefined) return row.id
  await scheduleMeetings(db, world.staff, 'planning', [date])
  return await landBoardMeeting(db, date)
}
