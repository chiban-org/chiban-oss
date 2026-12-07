import type { DbOrTx, Tx } from '@/db/client'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { PendingMove } from '@/features/lifecycle/kinds/registry'
import type { DeciderRef } from '@/features/lifecycle/runner/types'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import type { AuthoritySlot } from '@/features/packs/schema/slots'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { bindingInForce, type SlotBindingRow } from './caseBindings'
import { authoritySlotOf } from './declaredSlots'
import { thirdPartyIssues } from './thirdParty'

export type NonReservedDecider = Exclude<DeciderRef, { kind: 'reserved' }>

interface Held {
  slot: AuthoritySlot
  binding: SlotBindingRow
}

function slotsOf(transition: LifecycleTransition): AuthoritySlot[] {
  return transition.actors
    .map((a) => authoritySlotOf(a))
    .filter((s): s is AuthoritySlot => s !== undefined)
}

async function heldByParties(
  db: DbOrTx,
  ref: CaseRef,
  transition: LifecycleTransition,
  on: CivilDate,
): Promise<Held[]> {
  const out: Held[] = []
  for (const slot of slotsOf(transition)) {
    const binding = await bindingInForce(db, ref, slot.key, on)
    if (binding !== null && binding.source !== 'town') out.push({ slot, binding })
  }
  return out
}

export async function slotDeciderCheck(
  tx: Tx,
  move: PendingMove,
  decider: NonReservedDecider,
  _signal: AbortSignal,
): Promise<Result<void, 'forbidden'>> {
  if (decider.kind !== 'slot') {
    const held = await heldByParties(tx, move.case, move.transition, move.effectiveOn)
    return held.length === 0 ? ok(undefined) : err('forbidden')
  }
  const binding = await bindingInForce(tx, move.case, decider.slot, move.effectiveOn)
  const slot = authoritySlotOf(decider.slot)
  if (binding?.id !== decider.bindingId || slot === undefined) return err('forbidden')
  const issues = await thirdPartyIssues(tx, move.case, { slot, binding, on: move.effectiveOn })
  return issues.length === 0 ? ok(undefined) : err('forbidden')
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
    if ((await bindingInForce(db, ref, slot.key, on)) !== null) return []
  }
  return slots.map((s) => `${s.label} has no board for this case.`)
}

async function partyReasons(db: DbOrTx, ref: CaseRef, held: Held, on: CivilDate) {
  const issues = await thirdPartyIssues(db, ref, { ...held, on })
  if (issues.length > 0) return issues
  const name = held.binding.party?.name ?? ''
  return [`${held.slot.label} is held by ${name}; the town may not act on it.`]
}

export async function slotReasons(
  db: DbOrTx,
  ref: CaseRef,
  transition: LifecycleTransition,
  _viewer: Actor,
  on: CivilDate,
  _signal: AbortSignal,
): Promise<string[]> {
  const reasons = await unboundReasons(db, ref, transition, on)
  for (const held of await heldByParties(db, ref, transition, on)) {
    reasons.push(...(await partyReasons(db, ref, held, on)))
  }
  return reasons
}
