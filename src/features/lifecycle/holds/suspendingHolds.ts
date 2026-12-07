import type { Pack } from '@/features/packs/loadPack'

export function suspendingHoldKinds(pack: Pick<Pack, 'roles'>): readonly string[] {
  const { appealSuspension, enforcementSuspension } = pack.roles.holds
  return [appealSuspension, enforcementSuspension].filter((k): k is string => k !== null)
}
