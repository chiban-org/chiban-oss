import { clockRulesOf } from './conditionReferences'
import type { PackManifestData } from './manifest'

const FINAL_APPROVAL = 'project_final_approval'

function awaitsFinalApproval(m: PackManifestData): boolean {
  const byRule = clockRulesOf(m).some((r) => r.startEvent === FINAL_APPROVAL)
  const byLink = (m.linkKinds ?? []).some((k) => k.delivers?.events.includes(FINAL_APPROVAL))
  return byRule || byLink
}

export function projectCaseIssues(m: PackManifestData): string[] {
  const projects = (m.lifecycles ?? []).filter((l) => l.caseKind === 'project_case')
  const keys = [...new Set(projects.map((l) => l.key))]
  const several =
    keys.length > 1
      ? [`lifecycles ${keys.join(', ')} are project_case lifecycles; a pack declares at most one`]
      : []
  if (!awaitsFinalApproval(m)) return several
  const silent = projects
    .filter((l) =>
      l.transitions.every((t) =>
        [...(t.emits ?? []), ...Object.values(t.outcomeEmits ?? {}).flat()].every(
          (e) => e !== FINAL_APPROVAL,
        ),
      ),
    )
    .map(
      (l) =>
        `lifecycle ${l.key}@${l.version}: ${FINAL_APPROVAL} is awaited, so a move of the project lifecycle must emit it`,
    )
  return [...several, ...silent]
}
