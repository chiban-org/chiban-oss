import type { Lifecycle, LifecycleTransition } from './lifecycle'
import { fromOf } from './lifecycleGraphIssues'
import type { PackManifestData } from './manifest'

function outcomesOf(t: LifecycleTransition): string[] | null {
  if (typeof t.to === 'object') return Object.keys(t.to)
  const listed = t.action.outcomes
  return Array.isArray(listed) ? listed.map(String) : null
}

function disjointOutcomes(a: LifecycleTransition, b: LifecycleTransition): boolean {
  const left = outcomesOf(a)
  const right = outcomesOf(b)
  return left !== null && right !== null && !left.some((o) => right.includes(o))
}

function disjointSwitches(a: LifecycleTransition, b: LifecycleTransition): boolean {
  return (
    a.requiresSwitch !== undefined &&
    b.requiresSwitch !== undefined &&
    a.requiresSwitch !== b.requiresSwitch
  )
}

function applicantOnly(t: LifecycleTransition): boolean {
  return t.actors.every((actor) => actor === 'applicant')
}

function disjointActors(a: LifecycleTransition, b: LifecycleTransition): boolean {
  return (
    (applicantOnly(a) && !b.actors.includes('applicant')) ||
    (applicantOnly(b) && !a.actors.includes('applicant'))
  )
}

function mayShare(a: LifecycleTransition, b: LifecycleTransition): boolean {
  return disjointOutcomes(a, b) || disjointSwitches(a, b) || disjointActors(a, b)
}

function lifecyclePurposeIssues(l: Lifecycle): string[] {
  const at = `lifecycle ${l.key}@${l.version}:`
  const withPurpose = l.transitions.filter((t) => t.purpose !== undefined)
  return withPurpose.flatMap((a, index) =>
    withPurpose.slice(index + 1).flatMap((b) => {
      if (a.purpose !== b.purpose || mayShare(a, b)) return []
      const shared = fromOf(a).filter((state) => fromOf(b).includes(state))
      return shared.map(
        (state) =>
          `${at} transitions ${a.key} and ${b.key} share purpose ${a.purpose} from ${state}`,
      )
    }),
  )
}

export function purposeIssues(m: PackManifestData): string[] {
  return (m.lifecycles ?? []).flatMap(lifecyclePurposeIssues)
}
