import { AppError, ErrorIds } from '@/constants/errorIds'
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
): Lifecycle | null {
  const key = pack.classifications.find((c) => c.key === classificationKey)?.lifecycleKey
  if (key === undefined) return null
  const versions = (pack.lifecycles ?? []).filter((l) => l.key === key)
  return versions.reduce<Lifecycle | null>(
    (best, l) => (best === null || l.version > best.version ? l : best),
    null,
  )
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
    return app.state === 'suspended'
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
