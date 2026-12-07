import type { DbOrTx, Tx } from '@/db/client'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { PendingMove } from '@/features/lifecycle/kinds/registry'
import type { DeciderRef } from '@/features/lifecycle/runner/types'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import type { CivilDate } from '@/types/civilDate'
import { err, type Result } from '@/types/result'

export function slotDeciderCheck(
  _tx: Tx,
  _move: PendingMove,
  _decider: Extract<DeciderRef, { kind: 'slot' }>,
  _signal: AbortSignal,
): Promise<Result<void, 'forbidden'>> {
  return Promise.resolve(err('forbidden'))
}

export function slotReasons(
  _db: DbOrTx,
  _ref: CaseRef,
  _transition: LifecycleTransition,
  _viewer: Actor,
  _on: CivilDate,
  _signal: AbortSignal,
): Promise<string[]> {
  return Promise.resolve([])
}
