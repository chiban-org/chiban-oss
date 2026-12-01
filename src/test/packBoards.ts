import { and, eq, isNull, sql } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db, DbOrTx } from '@/db/client'
import { boards } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { boardTypeFor } from '@/features/boards/boardFunctions'
import { scheduleMeeting } from '@/features/boards/meetings'
import { boardIdOf } from '@/features/boards/townBoards'
import type { StatePack } from '@/features/packs/schema'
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

export async function adoptPackBoardKeys(db: DbOrTx, pack: StatePack): Promise<void> {
  const types = pack.manifest.boardTypes
  const seeded = [
    { seededKey: 'planning_board', fn: 'planning' },
    { seededKey: 'zba', fn: 'appeals' },
  ] as const
  for (const { seededKey, fn } of seeded) {
    const target = types.find((t) => t.function === fn)
    if (target === undefined || target.key === seededKey) continue
    await db
      .update(boards)
      .set({ kind: target.key })
      .where(and(eq(boards.kind, seededKey), isNull(boards.archivedAt)))
  }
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
