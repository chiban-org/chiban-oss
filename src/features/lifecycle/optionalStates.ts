import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema/lifecycle'

export function targetsOf(t: LifecycleTransition): string[] {
  if (t.to === undefined) return []
  return typeof t.to === 'string' ? [t.to] : Object.values(t.to)
}

export function statesSwitchedOff(
  lifecycle: Lifecycle,
  optionalStates: Readonly<Record<string, boolean>> | undefined,
): string[] {
  return lifecycle.states
    .filter((s) => s.optional !== undefined && optionalStates?.[s.key] === false)
    .map((s) => s.key)
}

function optionalOff(lifecycle: Lifecycle, off: readonly string[]): string[] {
  return lifecycle.states
    .filter((s) => s.optional !== undefined && off.includes(s.key))
    .map((s) => s.key)
}

export function entersOnlySwitchedOffStates(
  lifecycle: Lifecycle,
  t: LifecycleTransition,
  off: readonly string[],
): boolean {
  const targets = targetsOf(t)
  const gone = optionalOff(lifecycle, off)
  return targets.length > 0 && targets.every((s) => gone.includes(s))
}

export function bypassesOnlyStatesThatAreOn(
  lifecycle: Lifecycle,
  t: LifecycleTransition,
  off: readonly string[],
): boolean {
  const skipped = lifecycle.states.filter((s) => s.optional?.bypass === t.key)
  const gone = optionalOff(lifecycle, off)
  return skipped.length > 0 && skipped.every((s) => !gone.includes(s.key))
}

export function unavailableUnderOptionalStates(
  lifecycle: Lifecycle,
  t: LifecycleTransition,
  off: readonly string[],
): boolean {
  return (
    entersOnlySwitchedOffStates(lifecycle, t, off) || bypassesOnlyStatesThatAreOn(lifecycle, t, off)
  )
}

export function outcomeLeadsOff(
  lifecycle: Lifecycle,
  t: LifecycleTransition,
  target: string | null,
  off: readonly string[],
): boolean {
  return target !== null && targetsOf(t).length > 1 && optionalOff(lifecycle, off).includes(target)
}

export function outcomesStillOn(
  lifecycle: Lifecycle,
  t: LifecycleTransition,
  outcomes: readonly string[] | null,
  off: readonly string[],
): readonly string[] | null {
  if (outcomes === null || t.to === undefined || typeof t.to === 'string') return outcomes
  const to = t.to
  return outcomes.filter((o) => !outcomeLeadsOff(lifecycle, t, to[o] ?? null, off))
}
