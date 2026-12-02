import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import type { Actor } from '@/features/auth/actor'
import { createBoard } from '@/features/boards/boardAdmin'

const signal = new AbortController().signal

export async function createCouncil(db: Db, admin: Actor): Promise<{ boardId: string }> {
  const made = await createBoard(
    db,
    admin,
    { kind: 'council', name: 'Vellmora Council', shortName: 'Council' },
    signal,
  )
  if (!made.ok) throw new AppError(ErrorIds.DB_INVARIANT, `council failed: ${made.error}`)
  return made.value
}
