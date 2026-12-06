import type { Tx } from '@/db/client'
import type { AnyActor } from '@/features/audit/actorRef'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { stateOf } from '@/features/lifecycle/pinnedLifecycle'
import { targetFor } from '@/features/lifecycle/runner/moveChecks'
import type { DeciderRef } from '@/features/lifecycle/runner/types'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema/lifecycle'
import type { CivilDate } from '@/types/civilDate'
import { applicationPreflight, type PreflightError } from './applicationChecks'
import type { ApplicationMoveInput } from './applicationPayloads'

export interface PreflightPlan {
  ref: CaseRef
  lifecycle: Lifecycle
  transition: LifecycleTransition
  state: string
  actor: AnyActor
  decidedBy: DeciderRef
  effectiveOn: CivilDate
  kindInput: ApplicationMoveInput
  outcome: string | undefined
}

export async function preflightRefusal(
  tx: Tx,
  plan: PreflightPlan,
  signal: AbortSignal,
): Promise<PreflightError | null> {
  const target = targetFor(plan.transition, plan.outcome ?? null)
  if (!target.ok) return null
  const fromCategory = stateOf(plan.lifecycle, plan.state).category
  const toCategory =
    target.value === null ? fromCategory : stateOf(plan.lifecycle, target.value).category
  const checked = await applicationPreflight(
    tx,
    {
      case: plan.ref,
      lifecycle: plan.lifecycle,
      transition: plan.transition,
      fromState: plan.state,
      fromCategory,
      toCategory,
      byLaw: plan.transition.operationOfLaw !== undefined,
      effectiveOn: plan.effectiveOn,
      recordedBy: plan.actor,
      decidedBy: plan.decidedBy,
      kindInput: plan.kindInput,
    },
    signal,
  )
  return checked.ok ? null : checked.error
}
