import type { DbOrTx, Tx } from '@/db/client'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { PendingMove } from '@/features/lifecycle/kinds/registry'
import type { DeciderRef } from '@/features/lifecycle/runner/types'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { bindingInForce } from './caseBindings'
import { authoritySlotKeys, authoritySlotOf } from './declaredSlots'

export type NonReservedDecider = Exclude<DeciderRef, { kind: 'reserved' }>

function slotsOf(transition: LifecycleTransition): string[] {
  const declared = authoritySlotKeys()
  return transition.actors.filter((a) => declared.includes(a))
}

export async function slotDeciderCheck(
  tx: Tx,
  move: PendingMove,
  decider: NonReservedDecider,
  _signal: AbortSignal,
): Promise<Result<void, 'forbidden'>> {
  if (decider.kind !== 'slot') return ok(undefined)
  const binding = await bindingInForce(tx, move.case, decider.slot, move.effectiveOn)
  return binding?.id === decider.bindingId ? ok(undefined) : err('forbidden')
}

async function unboundReasons(
  db: DbOrTx,
  ref: CaseRef,
  transition: LifecycleTransition,
  on: CivilDate,
): Promise<string[]> {
  const slots = slotsOf(transition)
  if (slots.length === 0 || slots.length !== transition.actors.length) return []
  for (const slot of slots) {
    if ((await bindingInForce(db, ref, slot, on)) !== null) return []
  }
  return slots.map((s) => `${authoritySlotOf(s)?.label ?? s} has no board for this case.`)
}

export async function slotReasons(
  db: DbOrTx,
  ref: CaseRef,
  transition: LifecycleTransition,
  _viewer: Actor,
  on: CivilDate,
  _signal: AbortSignal,
): Promise<string[]> {
  return await unboundReasons(db, ref, transition, on)
}
