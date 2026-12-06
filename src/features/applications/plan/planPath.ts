import { ENGINE_ONLY_PURPOSES } from '@/features/lifecycle/purposes'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema/lifecycle'

export type PlanSwitches = Readonly<Record<string, boolean>>

const OFF_PATH_PURPOSES = ['withdraw', 'refuse', 'revoke']

function targetsOf(t: LifecycleTransition): string[] {
  if (t.to === undefined) return []
  return typeof t.to === 'string' ? [t.to] : [...new Set(Object.values(t.to))]
}

function onPath(t: LifecycleTransition, switches: PlanSwitches): boolean {
  if (t.to === undefined) return false
  if (t.operationOfLaw !== undefined || t.reopens === true || t.lateEntry === true) return false
  if (t.purpose !== undefined && ENGINE_ONLY_PURPOSES.includes(t.purpose)) return false
  if (t.purpose !== undefined && OFF_PATH_PURPOSES.includes(t.purpose)) return false
  return t.requiresSwitch === undefined || switches[t.requiresSwitch] === true
}

export function pathMoves(
  lifecycle: Lifecycle,
  state: string,
  switches: PlanSwitches,
): LifecycleTransition[] {
  return lifecycle.transitions.filter((t) => onPath(t, switches) && [t.from].flat().includes(state))
}

function isApprovedEnd(lifecycle: Lifecycle, key: string): boolean {
  return lifecycle.states.find((s) => s.key === key)?.category === 'closed_approved'
}

export function planPath(lifecycle: Lifecycle, state: string, switches: PlanSwitches): string[] {
  const came = new Map<string, string | null>([[state, null]])
  const queue = [state]
  for (const at of queue) {
    if (isApprovedEnd(lifecycle, at)) return chain(came, at)
    for (const t of pathMoves(lifecycle, at, switches)) {
      for (const to of targetsOf(t)) {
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
  switches: PlanSwitches,
): LifecycleTransition[] {
  const [state, next] = path
  if (state === undefined || next === undefined) return []
  return pathMoves(lifecycle, state, switches).filter((t) => targetsOf(t).includes(next))
}

export function aheadMovesOf(
  lifecycle: Lifecycle,
  path: readonly string[],
  switches: PlanSwitches,
  purpose: LifecycleTransition['purpose'],
): LifecycleTransition[] {
  return path
    .slice(1, -1)
    .flatMap((at, index) =>
      nextStepMoves(lifecycle, path.slice(index + 1), switches).filter(
        (t) => t.purpose === purpose,
      ),
    )
}
