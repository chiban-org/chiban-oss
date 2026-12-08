import type { Capability } from '@/constants/capabilities'
import { appealOwnedMoveCopy } from '@/features/appeals/appealOwnedMoves'
import { appealAfterMove } from '@/features/appeals/challengeOpening'
import { STEP_TYPES } from '@/features/lifecycle/steps/registry'
import { loadPack } from '@/features/packs/loadPack'
import { activePack } from '@/features/packs/registry'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { ok } from '@/types/result'
import type { CaseKindHook } from './registry'

const ENFORCEMENT_TARGETS: readonly string[] = ['enforcement_order', 'enforcement_case']

function appealsEnforcement(transition: LifecycleTransition): boolean {
  const pack = loadPack()
  const lifecycle = (pack.lifecycles ?? []).find((l) => l.transitions.includes(transition))
  if (lifecycle === undefined) return false
  const links = new Map((pack.linkKinds ?? []).map((k) => [k.key, k.to]))
  return activePack().appealRoutes.some(
    (r) =>
      r.lifecycle === lifecycle.key && ENFORCEMENT_TARGETS.includes(links.get(r.linkKind) ?? ''),
  )
}

function recorderCapability(transition: LifecycleTransition): Capability {
  return appealsEnforcement(transition)
    ? 'enforcement.record_service'
    : STEP_TYPES[transition.action.type].capability
}

export const APPEAL_HOOK: CaseKindHook = {
  async afterMove(tx, move, signal) {
    await appealAfterMove(tx, move, signal)
    return ok(undefined)
  },
  ownedMoveCopy: appealOwnedMoveCopy,
  decidesStaffPermission: (transition) => appealOwnedMoveCopy(transition) !== null,
  recorderCapability,
}
