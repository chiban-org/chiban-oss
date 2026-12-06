import { STEP_TYPES } from '@/features/lifecycle/steps/registry'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import type { CivilDate } from '@/types/civilDate'

export function applicationPayload(
  transition: LifecycleTransition,
  input: { effectiveOn: CivilDate; outcome?: string; payload?: Record<string, unknown> },
): Record<string, unknown> {
  const def = STEP_TYPES[transition.action.type]
  const takesOutcome = def.outcomes(transition.action) !== null
  return {
    [def.dateKey]: input.effectiveOn,
    ...(takesOutcome && input.outcome !== undefined ? { outcome: input.outcome } : {}),
    ...input.payload,
  }
}
