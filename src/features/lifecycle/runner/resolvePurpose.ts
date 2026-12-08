import { bypassesOnlyStatesThatAreOn } from '@/features/lifecycle/optionalStates'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import { stepOutcomes } from '@/features/lifecycle/steps/params'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { mappedStates } from '@/features/packs/schema/lifecycle'
import { err, ok, type Result } from '@/types/result'

export interface PurposeOptions {
  outcome?: string
  actor?: string
  switches: Readonly<Record<string, boolean>>
  optionalStatesOff: readonly string[]
}

export type PurposeError = 'no_transition' | 'ambiguous_transition'

function targetsOf(t: LifecycleTransition, outcome: string | undefined): string[] {
  if (t.to === undefined || typeof t.to === 'string' || outcome === undefined) {
    return mappedStates(t.to)
  }
  const target = Object.hasOwn(t.to, outcome) ? t.to[outcome] : undefined
  return typeof target === 'string' ? [target] : []
}

function declaredOutcomes(t: LifecycleTransition): readonly string[] | null {
  if (t.to !== undefined && typeof t.to !== 'string') return Object.keys(t.to)
  return stepOutcomes(t.action)
}

export function offersOutcome(t: LifecycleTransition, outcome: string): boolean {
  const declared = declaredOutcomes(t)
  return declared === null || declared.includes(outcome)
}

function offered(lifecycle: Lifecycle, t: LifecycleTransition, options: PurposeOptions): boolean {
  if (bypassesOnlyStatesThatAreOn(lifecycle, t, options.optionalStatesOff)) return false
  if (t.requiresSwitch !== undefined && options.switches[t.requiresSwitch] !== true) return false
  const declared = declaredOutcomes(t)
  if (options.outcome !== undefined && declared !== null && !declared.includes(options.outcome)) {
    return false
  }
  if (options.actor !== undefined && !t.actors.includes(options.actor)) return false
  const targets = targetsOf(t, options.outcome)
  return targets.length === 0 || targets.some((s) => !options.optionalStatesOff.includes(s))
}

export function resolvePurpose(
  lifecycle: Lifecycle,
  state: string,
  purpose: MovePurpose,
  options: PurposeOptions,
): Result<LifecycleTransition, PurposeError> {
  const found = lifecycle.transitions.filter(
    (t) =>
      t.purpose === purpose && [t.from].flat().includes(state) && offered(lifecycle, t, options),
  )
  if (found.length === 0) return err('no_transition')
  const [only] = found
  return found.length === 1 && only !== undefined ? ok(only) : err('ambiguous_transition')
}
