import type { ProceedingClassification } from '@/features/packs/schema'
import type { Lifecycle } from '@/features/packs/schema/lifecycle'
import type { PackManifestData } from '@/features/packs/schema/manifest'

export type TownFactValues = Readonly<Record<string, boolean | number | string | null | undefined>>

type ChoicePack = Pick<PackManifestData, 'lifecycles'>
type Chooser = Pick<ProceedingClassification, 'lifecycleKey' | 'lifecycleBy'>

function keyFor(classification: Chooser, facts: TownFactValues): string | null {
  if (classification.lifecycleKey !== undefined) return classification.lifecycleKey
  const by = classification.lifecycleBy
  if (by === undefined) return null
  const value = facts[by.townFact]
  const chosen = typeof value === 'string' ? by.lifecycles[value] : undefined
  return chosen ?? by.default
}

export function latestLifecycle(pack: ChoicePack, key: string): Lifecycle | null {
  return (pack.lifecycles ?? [])
    .filter((l) => l.key === key)
    .reduce<Lifecycle | null>(
      (best, l) => (best === null || l.version > best.version ? l : best),
      null,
    )
}

export function lifecycleFor(
  classification: Chooser,
  facts: TownFactValues,
  pack: ChoicePack,
): { key: string; version: number } | null {
  const key = keyFor(classification, facts)
  const found = key === null ? null : latestLifecycle(pack, key)
  return found === null ? null : { key: found.key, version: found.version }
}
