import type { DbOrTx } from '@/db/client'
import { boardBehaviour } from '@/features/boards/boardFunctions'
import { activeBoards, type BoardRow } from '@/features/boards/townBoards'

export async function activeEnforcementBoard(
  db: DbOrTx,
  signal: AbortSignal,
): Promise<BoardRow | null> {
  signal.throwIfAborted()
  const boards = await activeBoards(db)
  return boards.find((b) => boardBehaviour(b.kind).holdsCitationHearings) ?? null
}
