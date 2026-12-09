import type { CaseKind } from '@/features/lifecycle/caseRef'
import type { PackManifestData } from './manifest'
import type { StateCategory } from './stateCategories'

const REQUIRED_OF_EVERY_PACK: readonly CaseKind[] = [
  'enforcement_case',
  'inspection',
  'records_request',
]

function requiredKinds(m: PackManifestData): CaseKind[] {
  const citing = m.rules.some((r) => r.kind === 'citation')
  return [...REQUIRED_OF_EVERY_PACK, ...(citing ? (['citation'] as const) : [])]
}

const INSPECTION_CATEGORIES: readonly StateCategory[] = [
  'intake',
  'open',
  'closed_approved',
  'closed_other',
]

function inspectionCategoryIssues(m: PackManifestData): string[] {
  return (m.lifecycles ?? [])
    .filter((l) => l.caseKind === 'inspection')
    .flatMap((l) =>
      l.states
        .filter((s) => !INSPECTION_CATEGORIES.includes(s.category))
        .map(
          (s) =>
            `lifecycle ${l.key}@${l.version}: state ${s.key} has category ${s.category}, which an inspection cannot take (intake, open, closed_approved or closed_other)`,
        ),
    )
}

export function caseKindRequirementIssues(m: PackManifestData): string[] {
  const declared = new Set((m.lifecycles ?? []).map((l) => l.caseKind))
  return [
    ...requiredKinds(m)
      .filter((kind) => !declared.has(kind))
      .map((kind) => `lifecycles: no lifecycle for ${kind}`),
    ...inspectionCategoryIssues(m),
  ]
}
