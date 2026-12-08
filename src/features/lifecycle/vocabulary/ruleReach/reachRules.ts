import type { CaseKind } from '@/features/lifecycle/caseRef'
import type { HoldKind } from '@/features/packs/schema/lifecycle'
import type { PackManifestData } from '@/features/packs/schema/manifest'

export const PARCEL_CASE_KINDS: readonly CaseKind[] = [
  'application',
  'enforcement_case',
  'inspection',
]

export function reachingHoldKinds(
  holdKinds: readonly HoldKind[] | undefined,
  opened: CaseKind,
): HoldKind[] {
  return (holdKinds ?? []).filter((k) => k.reachesLaterCasesAtParcel?.kinds.includes(opened))
}

export function reachIssues(m: PackManifestData): string[] {
  return (m.holdKinds ?? []).flatMap((k) =>
    (k.reachesLaterCasesAtParcel?.kinds ?? [])
      .filter((kind) => !PARCEL_CASE_KINDS.includes(kind))
      .map(
        (kind) => `holdKind ${k.key}: reachesLaterCasesAtParcel names ${kind}, which has no parcel`,
      ),
  )
}
