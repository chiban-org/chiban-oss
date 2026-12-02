import { and, eq, exists, isNull, ne, not } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { boardMeetings, boardPackets, boards, reviewAssignments } from '@/db/schema'
import { activePack } from '@/features/packs/registry'
import { type StatePack, UNIQUE_BOARD_FUNCTIONS } from '@/features/packs/schema'

export interface RekeyedBoard {
  boardId: string
  kind: string
}

export async function adoptPackBoardKeys(db: DbOrTx, pack: StatePack): Promise<RekeyedBoard[]> {
  const rekeyed: RekeyedBoard[] = []
  for (const fn of UNIQUE_BOARD_FUNCTIONS) {
    const target = pack.manifest.boardTypes.find((t) => t.function === fn)
    if (target === undefined) continue
    const rows = await db
      .update(boards)
      .set({ kind: target.key })
      .where(
        and(eq(boards.boardFunction, fn), isNull(boards.archivedAt), ne(boards.kind, target.key)),
      )
      .returning({ boardId: boards.id, kind: boards.kind })
    rekeyed.push(...rows)
  }
  return rekeyed
}

export async function archiveUndeclaredBoards(db: DbOrTx, pack: StatePack): Promise<string[]> {
  const undeclared = UNIQUE_BOARD_FUNCTIONS.filter(
    (fn) => !pack.manifest.boardTypes.some((t) => t.function === fn),
  )
  const archived: string[] = []
  for (const fn of undeclared) {
    const rows = await db
      .update(boards)
      .set({ archivedAt: new Date() })
      .where(
        and(
          eq(boards.boardFunction, fn),
          isNull(boards.archivedAt),
          not(exists(db.select().from(boardMeetings).where(eq(boardMeetings.boardId, boards.id)))),
          not(exists(db.select().from(boardPackets).where(eq(boardPackets.boardId, boards.id)))),
          not(
            exists(
              db.select().from(reviewAssignments).where(eq(reviewAssignments.boardId, boards.id)),
            ),
          ),
        ),
      )
      .returning({ boardId: boards.id })
    archived.push(...rows.map((r) => r.boardId))
  }
  return archived
}

export async function syncPackBoardKeys(db: DbOrTx, signal: AbortSignal): Promise<RekeyedBoard[]> {
  signal.throwIfAborted()
  const pack = activePack()
  const rekeyed = await adoptPackBoardKeys(db, pack)
  await archiveUndeclaredBoards(db, pack)
  return rekeyed
}
