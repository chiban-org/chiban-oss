import { and, eq, gte, inArray, isNull, lte, or } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { boardMemberships } from '@/db/schema'
import { boardForKind } from '@/features/boards/townBoards'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadPack } from '@/features/packs/loadPack'
import { type LifecycleTransition, RESERVED_ACTORS } from '@/features/packs/schema/lifecycle'
import type { CivilDate } from '@/types/civilDate'
import { disqualifiedOn } from './store'

export async function decidingBoardId(
  db: DbOrTx,
  transition: LifecycleTransition,
  signal: AbortSignal,
): Promise<string | null> {
  const roles = (loadPack().lifecycleRoles ?? []).map((r) => r.key)
  const kind = transition.actors.find(
    (a) => !(RESERVED_ACTORS as readonly string[]).includes(a) && !roles.includes(a),
  )
  if (kind === undefined) return null
  return (await boardForKind(db, kind, signal))?.id ?? null
}

async function keepsRoster(db: DbOrTx, boardId: string): Promise<boolean> {
  const [any] = await db
    .select({ id: boardMemberships.id })
    .from(boardMemberships)
    .where(eq(boardMemberships.boardId, boardId))
    .limit(1)
  return any !== undefined
}

export async function disqualifiedSeatedCountOn(
  db: DbOrTx,
  ref: CaseRef,
  boardId: string | null,
  on: CivilDate,
): Promise<number> {
  const people = [...new Set((await disqualifiedOn(db, ref, on)).map((d) => d.userId))]
  if (people.length === 0) return 0
  if (boardId === null || !(await keepsRoster(db, boardId))) return people.length
  const seated = await db
    .selectDistinct({ userId: boardMemberships.userId })
    .from(boardMemberships)
    .where(
      and(
        eq(boardMemberships.boardId, boardId),
        inArray(boardMemberships.userId, people),
        lte(boardMemberships.termStart, on),
        or(isNull(boardMemberships.termEnd), gte(boardMemberships.termEnd, on)),
      ),
    )
  return seated.length
}
