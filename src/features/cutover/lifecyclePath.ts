import { ENGINE_ONLY_PURPOSES } from '@/features/lifecycle/purposes'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema/lifecycle'

function walkable(
  transition: LifecycleTransition,
  switches: Readonly<Record<string, boolean>>,
): boolean {
  if (transition.to === undefined) return false
  if (transition.purpose !== undefined && ENGINE_ONLY_PURPOSES.includes(transition.purpose)) {
    return false
  }
  return transition.requiresSwitch === undefined || switches[transition.requiresSwitch] === true
}

function targetsOf(transition: LifecycleTransition): string[] {
  if (transition.to === undefined) return []
  const listed = typeof transition.to === 'string' ? [transition.to] : Object.values(transition.to)
  return [...new Set(listed)]
}

export interface PathStep {
  transition: LifecycleTransition
  to: string
}

export function lifecyclePath(
  lifecycle: Lifecycle,
  target: string,
  switches: Readonly<Record<string, boolean>>,
): PathStep[] | null {
  const paths = new Map<string, PathStep[]>([[lifecycle.initial, []]])
  const queue = [lifecycle.initial]
  for (const state of queue) {
    const here = paths.get(state) ?? []
    if (state === target) return here
    for (const transition of lifecycle.transitions) {
      if (!walkable(transition, switches) || ![transition.from].flat().includes(state)) {
        continue
      }
      for (const next of targetsOf(transition)) {
        if (paths.has(next)) continue
        paths.set(next, [...here, { transition, to: next }])
        queue.push(next)
      }
    }
  }
  return null
}

export function lifecyclePathThrough(
  lifecycle: Lifecycle,
  target: string,
  switches: Readonly<Record<string, boolean>>,
  waypoints: readonly string[],
): PathStep[] | null {
  for (const waypoint of waypoints) {
    const head = lifecyclePath(lifecycle, waypoint, switches)
    const tail = lifecyclePath({ ...lifecycle, initial: waypoint }, target, switches)
    if (head !== null && tail !== null) return [...head, ...tail]
  }
  return null
}

export function pathEnters(path: readonly PathStep[], states: readonly string[]) {
  return path.some((step) => states.includes(step.to))
}
