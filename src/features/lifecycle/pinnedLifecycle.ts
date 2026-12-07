import { AppError, ErrorIds } from '@/constants/errorIds'
import { lifecycleFor, type TownFactValues } from '@/features/lifecycle/choose/lifecycleFor'
import type {
  Lifecycle,
  LifecycleState,
  LifecycleTransition,
} from '@/features/packs/schema/lifecycle'
import type { PackManifestData } from '@/features/packs/schema/manifest'

type LifecyclePack = Pick<PackManifestData, 'classifications' | 'lifecycles'>

export function lifecycleForClassification(
  pack: LifecyclePack,
  classificationKey: string,
  facts: TownFactValues = {},
): Lifecycle | null {
  const classification = pack.classifications.find((c) => c.key === classificationKey)
  if (classification === undefined) return null
  const chosen = lifecycleFor(classification, facts, pack)
  return chosen === null ? null : pinnedLifecycle(pack, chosen.key, chosen.version)
}

export function lifecycleStateKeys(pack: LifecyclePack, classificationKey: string): string[] {
  return (lifecycleForClassification(pack, classificationKey)?.states ?? []).map((s) => s.key)
}

export function pinnedLifecycle(
  pack: Pick<PackManifestData, 'lifecycles'>,
  key: string,
  version: number,
): Lifecycle {
  const found = (pack.lifecycles ?? []).find((l) => l.key === key && l.version === version)
  if (found === undefined) {
    throw new AppError(ErrorIds.PACK_INVALID, 'No such lifecycle version', { key, version })
  }
  return found
}

export function lifecycleStateLabels(
  pack: Pick<PackManifestData, 'lifecycles'>,
  key: string,
  version: number,
): Map<string, string> {
  return new Map(pinnedLifecycle(pack, key, version).states.map((s) => [s.key, s.label]))
}

export function stateOf(lifecycle: Lifecycle, key: string): LifecycleState {
  const found = lifecycle.states.find((s) => s.key === key)
  if (found === undefined) {
    throw new AppError(ErrorIds.PACK_INVALID, 'No such lifecycle state', {
      lifecycle: lifecycle.key,
      state: key,
    })
  }
  return found
}

export function isSuspensionState(
  pack: Pick<PackManifestData, 'lifecycles'>,
  app: { state: string; lifecycleKey: string | null; lifecycleVersion: number | null },
): boolean {
  if (app.lifecycleKey === null || app.lifecycleVersion === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, `Application in ${app.state} has no lifecycle`)
  }
  return pinnedLifecycle(pack, app.lifecycleKey, app.lifecycleVersion).transitions.some(
    (t) =>
      t.purpose === 'suspend' &&
      t.to !== undefined &&
      (typeof t.to === 'string' ? [t.to] : Object.values(t.to)).includes(app.state),
  )
}

export function transitionOf(lifecycle: Lifecycle, key: string): LifecycleTransition | null {
  return lifecycle.transitions.find((t) => t.key === key) ?? null
}
