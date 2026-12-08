import type { MovePurpose } from '@/features/lifecycle/purposes'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'

export type PurposeOwners = ReadonlyMap<MovePurpose, string>

export function ownedByPurpose(owners: PurposeOwners) {
  return (transition: LifecycleTransition): string | null =>
    transition.purpose === undefined ? null : (owners.get(transition.purpose) ?? null)
}
