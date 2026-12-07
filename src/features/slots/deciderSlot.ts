import type { DbOrTx, Tx } from '@/db/client'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { PendingMove } from '@/features/lifecycle/kinds/registry'
import type { DeciderRef } from '@/features/lifecycle/runner/types'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type NonReservedDecider = Exclude<DeciderRef, { kind: 'reserved' }>

export function slotDeciderCheck(
  _tx: Tx,
  _move: PendingMove,
  decider: NonReservedDecider,
  _signal: AbortSignal,
): Promise<Result<void, 'forbidden'>> {
  return Promise.resolve(decider.kind === 'slot' ? err('forbidden') : ok(undefined))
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
