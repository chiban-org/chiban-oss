import type { CaseKind } from '@/features/lifecycle/caseRef'
import type { PackManifestData } from './manifest'

const REQUIRED_OF_EVERY_PACK: readonly CaseKind[] = [
  'enforcement_case',
  'inspection',
  'records_request',
]

function requiredKinds(m: PackManifestData): CaseKind[] {
  const citing = m.rules.some((r) => r.kind === 'citation')
  return [...REQUIRED_OF_EVERY_PACK, ...(citing ? (['citation'] as const) : [])]
}

export function caseKindRequirementIssues(m: PackManifestData): string[] {
  const declared = new Set((m.lifecycles ?? []).map((l) => l.caseKind))
  return requiredKinds(m)
    .filter((kind) => !declared.has(kind))
    .map((kind) => `lifecycles: no lifecycle for ${kind}`)
}
