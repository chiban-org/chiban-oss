import { type LinkShape, shapeOf } from './linkKindFields'
import type { PackRoles } from './roles'

interface RoleLinkKind {
  key: string
  shape?: LinkShape
  from: string
  to: string
}

interface RoleTargets {
  ruleKeys: ReadonlySet<string>
  classificationKeys: ReadonlySet<string>
  seriesKeys: ReadonlySet<string>
  holdKindKeys: ReadonlySet<string>
  linkKinds: readonly RoleLinkKind[]
}

function named(value: string | readonly string[] | null): string[] {
  if (value === null) return []
  return typeof value === 'string' ? [value] : [...value]
}

function unknownIn(
  section: Record<string, string | readonly string[] | null>,
  sectionName: string,
  known: ReadonlySet<string>,
  noun: string,
): string[] {
  return Object.entries(section).flatMap(([role, value]) =>
    named(value)
      .filter((key) => !known.has(key))
      .map((key) => `role ${sectionName}.${role} names unknown ${noun} ${key}`),
  )
}

function groupMatches(entry: string, ruleKeys: ReadonlySet<string>): boolean {
  return entry.endsWith('.')
    ? [...ruleKeys].some((key) => key.startsWith(entry))
    : ruleKeys.has(entry)
}

function relianceKindIssues(key: string | null, kinds: readonly RoleLinkKind[]): string[] {
  const kind = kinds.find((k) => k.key === key)
  if (kind === undefined) return []
  const writable =
    shapeOf(kind) === 'prerequisite' && kind.from === 'application' && kind.to === 'application'
  return writable
    ? []
    : [
        `role links.reliance names link kind ${kind.key}, which is not a prerequisite link from application to application`,
      ]
}

function caseRoleIssues(roles: PackRoles, targets: RoleTargets): string[] {
  const holds = {
    appealSuspension: roles.holds.appealSuspension,
    enforcementSuspension: roles.holds.enforcementSuspension,
  }
  const links = { reliance: roles.links.reliance }
  const linkKindKeys = new Set(targets.linkKinds.map((k) => k.key))
  return [
    ...unknownIn(holds, 'holds', targets.holdKindKeys, 'hold kind'),
    ...unknownIn(links, 'links', linkKindKeys, 'link kind'),
    ...relianceKindIssues(roles.links.reliance, targets.linkKinds),
  ]
}

export function roleIssues(roles: PackRoles, targets: RoleTargets): string[] {
  const groups = Object.entries(roles.ruleGroups).flatMap(([group, entries]) =>
    entries
      .filter((entry) => !groupMatches(entry, targets.ruleKeys))
      .map((entry) => `role ruleGroups.${group} entry ${entry} matches no rule`),
  )
  const gates =
    roles.gates.abutterListFresh !== null && roles.rules.abutterListAge === null
      ? ['role gates.abutterListFresh needs rules.abutterListAge']
      : []
  const variance = roles.gates.varianceRecorded
  const varianceGate =
    variance !== null && !targets.ruleKeys.has(variance)
      ? [`role gates.varianceRecorded names unknown rule ${variance}`]
      : []
  return [
    ...unknownIn(roles.rules, 'rules', targets.ruleKeys, 'rule'),
    ...unknownIn(
      roles.classifications,
      'classifications',
      targets.classificationKeys,
      'classification',
    ),
    ...unknownIn(roles.recordSeries, 'recordSeries', targets.seriesKeys, 'series'),
    ...caseRoleIssues(roles, targets),
    ...groups,
    ...gates,
    ...varianceGate,
  ]
}
