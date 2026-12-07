import { loadPack, type Pack } from '@/features/packs/loadPack'
import type { LinkKind } from '@/features/packs/schema'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { type MemberFilter, shapeOf } from '@/features/packs/schema/linkKindFields'

export interface TownReach {
  kind: LinkKind
  filter: MemberFilter
  holdKind: string | null
}

export type MemberHoldEffect = 'place' | 'release'

export function townLinkKinds(pack: Pick<Pack, 'linkKinds'> = loadPack()): LinkKind[] {
  return (pack.linkKinds ?? []).filter(
    (k) =>
      shapeOf(k) === 'town' &&
      k.from === 'town_case' &&
      (k.delivers !== undefined || k.holdsReach !== undefined),
  )
}

function emittedBy(transition: LifecycleTransition): Set<string> {
  return new Set([
    ...(transition.emits ?? []),
    ...Object.values(transition.outcomeEmits ?? {}).flat(),
  ])
}

export function memberHoldEffect(
  transition: LifecycleTransition,
  holdKind: string,
): MemberHoldEffect | null {
  const effect = (transition.effects ?? [])
    .filter(
      (e) =>
        (e.type === 'place_hold' || e.type === 'release_hold') &&
        e.target === 'members' &&
        e.holdKind === holdKind,
    )
    .at(-1)
  if (effect === undefined) return null
  return effect.type === 'place_hold' ? 'place' : 'release'
}

function deliveryReach(kind: LinkKind, emitted: Set<string>): TownReach[] {
  const delivers = kind.delivers
  if (delivers === undefined || !delivers.events.some((e) => emitted.has(e))) return []
  return [{ kind, filter: delivers.to, holdKind: null }]
}

function holdReach(kind: LinkKind, transition: LifecycleTransition): TownReach[] {
  return (kind.holdsReach ?? []).flatMap((entry) =>
    memberHoldEffect(transition, entry.holdKind) === 'place'
      ? [{ kind, filter: entry.to, holdKind: entry.holdKind }]
      : [],
  )
}

export function reachesOf(
  transition: LifecycleTransition,
  pack: Pick<Pack, 'linkKinds'> = loadPack(),
): TownReach[] {
  const emitted = emittedBy(transition)
  return townLinkKinds(pack).flatMap((kind) => [
    ...deliveryReach(kind, emitted),
    ...holdReach(kind, transition),
  ])
}
