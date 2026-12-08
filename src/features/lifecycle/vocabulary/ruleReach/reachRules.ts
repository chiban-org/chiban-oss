import type { CaseKind } from '@/features/lifecycle/caseRef'
import type { HoldKind } from '@/features/packs/schema/lifecycle'
import type { PackManifestData } from '@/features/packs/schema/manifest'

export const RELEASE_REACHED_HOLDS = 'release_reached_holds'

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

function reaches(m: PackManifestData, key: unknown): boolean {
  return (m.holdKinds ?? []).some((k) => k.key === key && k.reachesLaterCasesAtParcel !== undefined)
}

function kindIssues(m: PackManifestData): string[] {
  return (m.holdKinds ?? []).flatMap((k) => {
    const reach = k.reachesLaterCasesAtParcel
    if (reach === undefined) return []
    const unplaced = reach.kinds
      .filter((kind) => !PARCEL_CASE_KINDS.includes(kind))
      .map(
        (kind) => `holdKind ${k.key}: reachesLaterCasesAtParcel names ${kind}, which has no parcel`,
      )
    const released =
      k.releaseOn === undefined
        ? []
        : [
            `holdKind ${k.key}: a hold that reaches later cases at a parcel cannot declare releaseOn`,
          ]
    return [...unplaced, ...released]
  })
}

function transitionIssues(m: PackManifestData): string[] {
  return (m.lifecycles ?? []).flatMap((lifecycle) =>
    lifecycle.transitions.flatMap((t) => {
      const where = `lifecycle ${lifecycle.key} transition ${t.key}`
      const effects = t.effects ?? []
      const releasedHere = effects
        .filter((e) => e.type === 'release_hold' && (e.target ?? 'self') === 'self')
        .map((e) => e.holdKind)
      const reachedHere = effects
        .filter((e) => e.type === RELEASE_REACHED_HOLDS)
        .map((e) => e.holdKind)
      return [
        ...reachedHere
          .filter((key) => !reaches(m, key))
          .map(
            (key) =>
              `${where}: ${RELEASE_REACHED_HOLDS} names ${String(key)}, which reaches no later case`,
          ),
        ...releasedHere
          .filter((key) => reaches(m, key) && !reachedHere.includes(key))
          .map((key) => `${where}: releases ${String(key)} without ${RELEASE_REACHED_HOLDS}`),
      ]
    }),
  )
}

export function reachIssues(m: PackManifestData): string[] {
  return [...kindIssues(m), ...transitionIssues(m)]
}
