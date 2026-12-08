import { and, eq, gte, inArray, isNull, lte, or } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { boardMemberships, slotBindings } from '@/db/schema'
import { boardForKind } from '@/features/boards/townBoards'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { DeciderRef } from '@/features/lifecycle/runner/types'
import { loadPack } from '@/features/packs/loadPack'
import { type LifecycleTransition, RESERVED_ACTORS } from '@/features/packs/schema/lifecycle'
import { authoritySlotKeys } from '@/features/slots/declaredSlots'
import type { CivilDate } from '@/types/civilDate'
import { disqualifiedOn } from './store'

async function boundBoardId(db: DbOrTx, bindingId: string): Promise<string | null> {
  const [binding] = await db
    .select({ boardId: slotBindings.boardId })
    .from(slotBindings)
    .where(eq(slotBindings.id, bindingId))
  return binding?.boardId ?? null
}

export async function decidingBoardId(
  db: DbOrTx,
  transition: LifecycleTransition,
  signal: AbortSignal,
  decider?: DeciderRef,
): Promise<string | null> {
  if (decider?.kind === 'slot') return await boundBoardId(db, decider.bindingId)
  const pack = loadPack()
  const roles = (pack.lifecycleRoles ?? []).map((r) => r.key)
  const slots = authoritySlotKeys()
  const kind = transition.actors.find(
    (a) =>
      !(RESERVED_ACTORS as readonly string[]).includes(a) &&
      !roles.includes(a) &&
      !slots.includes(a),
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
  leftOutUsers: readonly string[] = [],
): Promise<number> {
  const people = [...new Set((await disqualifiedOn(db, ref, on)).map((d) => d.userId))].filter(
    (userId) => !leftOutUsers.includes(userId),
  )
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
