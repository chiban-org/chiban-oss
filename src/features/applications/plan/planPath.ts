import { unavailableUnderOptionalStates } from '@/features/lifecycle/optionalStates'
import { ENGINE_ONLY_PURPOSES } from '@/features/lifecycle/purposes'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { switchesRuleOut } from '@/features/workflow/lifecycleSwitches'

export type PlanSwitches = Readonly<Record<string, boolean>>

export interface PlanSettings {
  switches: PlanSwitches
  optionalStatesOff: readonly string[]
}

const OFF_PATH_PURPOSES = ['withdraw', 'refuse', 'revoke']

function targetsOf(t: LifecycleTransition, off: readonly string[] = []): string[] {
  if (t.to === undefined) return []
  const all = typeof t.to === 'string' ? [t.to] : [...new Set(Object.values(t.to))]
  return all.filter((s) => !off.includes(s))
}

function onPath(lifecycle: Lifecycle, t: LifecycleTransition, settings: PlanSettings): boolean {
  const { switches, optionalStatesOff } = settings
  if (t.to === undefined) return false
  if (unavailableUnderOptionalStates(lifecycle, t, optionalStatesOff)) return false
  if (t.operationOfLaw !== undefined || t.reopens === true || t.lateEntry === true) return false
  if (t.purpose !== undefined && ENGINE_ONLY_PURPOSES.includes(t.purpose)) return false
  if (t.purpose !== undefined && OFF_PATH_PURPOSES.includes(t.purpose)) return false
  if (switchesRuleOut(t.when, switches)) return false
  return t.requiresSwitch === undefined || switches[t.requiresSwitch] === true
}

export function pathMoves(
  lifecycle: Lifecycle,
  state: string,
  settings: PlanSettings,
): LifecycleTransition[] {
  return lifecycle.transitions.filter(
    (t) => onPath(lifecycle, t, settings) && [t.from].flat().includes(state),
  )
}

function isApprovedEnd(lifecycle: Lifecycle, key: string): boolean {
  return lifecycle.states.find((s) => s.key === key)?.category === 'closed_approved'
}

export function planPath(lifecycle: Lifecycle, state: string, settings: PlanSettings): string[] {
  const off = settings.optionalStatesOff
  const came = new Map<string, string | null>([[state, null]])
  const queue = [state]
  for (const at of queue) {
    if (isApprovedEnd(lifecycle, at)) return chain(came, at)
    for (const t of pathMoves(lifecycle, at, settings)) {
      for (const to of targetsOf(t, off)) {
        if (came.has(to)) continue
        came.set(to, at)
        queue.push(to)
      }
    }
  }
  return [state]
}

function chain(came: ReadonlyMap<string, string | null>, end: string): string[] {
  const path = [end]
  for (let at = came.get(end) ?? null; at !== null; at = came.get(at) ?? null) path.unshift(at)
  return path
}

export function nextStepMoves(
  lifecycle: Lifecycle,
  path: readonly string[],
  settings: PlanSettings,
): LifecycleTransition[] {
  const [state, next] = path
  if (state === undefined || next === undefined) return []
  return pathMoves(lifecycle, state, settings).filter((t) =>
    targetsOf(t, settings.optionalStatesOff).includes(next),
  )
}

export function aheadMovesOf(
  lifecycle: Lifecycle,
  path: readonly string[],
  settings: PlanSettings,
  purpose: LifecycleTransition['purpose'],
): LifecycleTransition[] {
  return path
    .slice(1, -1)
    .flatMap((at, index) =>
      nextStepMoves(lifecycle, path.slice(index + 1), settings).filter(
        (t) => t.purpose === purpose,
      ),
    )
}
