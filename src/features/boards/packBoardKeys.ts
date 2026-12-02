import { and, eq, isNull, ne } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { boards } from '@/db/schema'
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

export async function syncPackBoardKeys(db: DbOrTx, signal: AbortSignal): Promise<RekeyedBoard[]> {
  signal.throwIfAborted()
  return await adoptPackBoardKeys(db, activePack())
}
