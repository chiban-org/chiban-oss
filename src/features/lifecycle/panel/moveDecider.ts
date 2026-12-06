import type { DbOrTx } from '@/db/client'
import type { Actor } from '@/features/auth/actor'
import { boardIdOf } from '@/features/boards/townBoards'
import type { DeciderRef } from '@/features/lifecycle/runner/types'
import { loadPack } from '@/features/packs/loadPack'
import {
  type LifecycleTransition,
  RESERVED_ACTORS,
  type ReservedActor,
} from '@/features/packs/schema/lifecycle'

function isReserved(actor: string): actor is ReservedActor {
  return (RESERVED_ACTORS as readonly string[]).includes(actor)
}

export async function deciderFor(
  db: DbOrTx,
  viewer: Actor,
  transition: LifecycleTransition,
  payload: Record<string, unknown> = {},
  chosen?: string,
): Promise<DeciderRef> {
  const person: DeciderRef = { kind: 'person', userId: chosen ?? viewer.userId }
  const requester = transition.action.type === 'review_request' ? payload.requested_by : undefined
  const requesterActor =
    typeof requester === 'string' && transition.actors.includes(requester) ? requester : null
  const first = requesterActor ?? transition.actors[0] ?? 'official'
  if (first === 'official') return person
  if (isReserved(first)) {
    return { kind: 'reserved', actor: first }
  }
  const roles = (loadPack().lifecycleRoles ?? []).map((r) => r.key)
  if (requesterActor !== null && roles.includes(requesterActor)) return person
  const board = transition.actors.find((a) => !roles.includes(a))
  if (board === undefined) return person
  return { kind: 'body', boardId: await boardIdOf(db, board) }
}
