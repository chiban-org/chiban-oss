import { localOptionFactIssues } from '../localOptionChecks'
import { clockRulesOf } from './conditionReferences'
import { type FactCondition, flattenConditions, type OnlyWhen } from './factConditions'
import type { PackManifestData } from './manifest'

function guardReferenceIssue(c: FactCondition, m: PackManifestData): string | null {
  if (c.fact === 'clockDeadline' && !clockRulesOf(m).some((r) => r.key === c.clock)) {
    return `names clock ${c.clock}, which is not a clock rule`
  }
  if (c.fact === 'linked' && !(m.linkKinds ?? []).some((k) => k.key === c.link)) {
    return `names link kind ${c.link}, which the pack does not declare`
  }
  return null
}

export function guardIssues(
  where: string,
  onlyWhen: OnlyWhen | undefined,
  m: PackManifestData,
): string[] {
  return flattenConditions(onlyWhen).flatMap((c) => {
    const guard = guardReferenceIssue(c, m)
    return guard === null ? [] : [`${where} condition ${guard}`]
  })
}

export function declaredFactIssues(
  where: string,
  onlyWhen: OnlyWhen | undefined,
  m: PackManifestData,
): string[] {
  const determinations = new Set(m.determinations.map((d) => d.key))
  const options = new Map(m.localOptions.options.map((o) => [o.key, o]))
  return flattenConditions(onlyWhen).flatMap((c) => {
    if (c.fact === 'determination' && !determinations.has(c.key)) {
      return [`${where} condition names determination ${c.key}, which the pack does not declare`]
    }
    const guard = guardReferenceIssue(c, m)
    if (guard !== null) return [`${where} condition ${guard}`]
    return c.fact === 'localOption' ? localOptionFactIssues(where, c, options) : []
  })
}
