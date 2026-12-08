import { ENGINE_EVENTS } from '@/features/lifecycle/events/engineEvents'
import type { Lifecycle } from './lifecycle'
import { shapeOf } from './linkKindFields'
import type { PackManifestData } from './manifest'

function targetKinds(m: PackManifestData, l: Lifecycle, link: string | undefined): string[] {
  const kinds = m.linkKinds ?? []
  if (link !== undefined) {
    const named = kinds.find((k) => k.key === link)
    if (named === undefined) return []
    return [named.from === l.caseKind ? named.to : named.from]
  }
  return kinds.filter((k) => k.from === l.caseKind && shapeOf(k) === 'child').map((k) => k.to)
}

export function parentEngineEvents(
  m: PackManifestData,
  l: Lifecycle,
  link: string | undefined,
): ReadonlySet<string> {
  const kinds: readonly string[] = targetKinds(m, l, link)
  return new Set(
    Object.entries(ENGINE_EVENTS).flatMap(([kind, keys]) => (kinds.includes(kind) ? keys : [])),
  )
}
