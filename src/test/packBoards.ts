import { sql } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import type { Actor } from '@/features/auth/actor'
import { boardTypeFor } from '@/features/boards/boardFunctions'
import { scheduleMeeting } from '@/features/boards/meetings'
import { boardIdOf } from '@/features/boards/townBoards'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

export type FixtureBoard = 'planning' | 'appeals' | 'planning_board' | 'zba'

const FUNCTION_OF_SEEDED: Readonly<Record<FixtureBoard, 'planning' | 'appeals'>> = {
  planning: 'planning',
  appeals: 'appeals',
  planning_board: 'planning',
  zba: 'appeals',
}

export function fixtureBoardKey(board: FixtureBoard): string {
  const fn = FUNCTION_OF_SEEDED[board]
  const key = boardTypeFor(fn)
  if (key === null) throw new AppError(ErrorIds.DB_INVARIANT, `the pack declares no ${fn} board`)
  return key
}

export function boardIdSql(board: FixtureBoard) {
  return sql`(select id from boards where kind = ${fixtureBoardKey(board)} and archived_at is null)`
}

export async function scheduleMeetings(
  db: Db,
  actor: Actor,
  board: FixtureBoard,
  dates: string[],
): Promise<void> {
  for (const meetingDate of dates) {
    const made = await scheduleMeeting(
      db,
      actor,
      {
        boardId: await boardIdOf(db, fixtureBoardKey(board)),
        meetingDate: meetingDate as CivilDate,
        kind: 'regular',
      },
      signal,
    )
    if (!made.ok) throw new AppError(ErrorIds.DB_INVARIANT, `meeting ${meetingDate} failed`)
  }
}
