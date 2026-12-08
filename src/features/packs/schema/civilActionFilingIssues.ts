import type { Lifecycle, LifecycleTransition } from './lifecycle'
import type { PackManifestData } from './manifest'

export const CIVIL_ACTION_FILED = 'filed'

function recordsFiling(t: LifecycleTransition): boolean {
  const outcomes = t.action.outcomes
  return (
    t.action.type === 'court_ruling' &&
    Array.isArray(outcomes) &&
    outcomes.map(String).includes(CIVIL_ACTION_FILED)
  )
}

function lifecycleFilingIssues(l: Lifecycle): string[] {
  if (l.caseKind !== 'enforcement_case') return []
  return l.transitions
    .filter((t) => t.purpose === 'file_civil_action' && !recordsFiling(t))
    .map(
      (t) =>
        `lifecycle ${l.key}@${l.version}: transition ${t.key} records a civil action, so it must be a court_ruling step offering the outcome ${CIVIL_ACTION_FILED}`,
    )
}

export function civilActionFilingIssues(m: Pick<PackManifestData, 'lifecycles'>): string[] {
  return (m.lifecycles ?? []).flatMap(lifecycleFilingIssues)
}
