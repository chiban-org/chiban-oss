import { conditionIssues } from './conditionReferences'
import { declaredFactIssues } from './lifecycleFactIssues'
import type { PackManifestData } from './manifest'

export function gateConditionIssues(m: PackManifestData): string[] {
  return m.rules.flatMap((r) => {
    if (r.kind !== 'gate' || r.condition === undefined) return []
    const where = `gate ${r.key}`
    return [...conditionIssues(where, r.condition, m), ...declaredFactIssues(where, r.condition, m)]
  })
}
