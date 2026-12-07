import type { PackEvent } from '@/features/packs/schema'

export const ME_BOA_APPROVED = 'me.boa_approved'
export const RECORDED_AT_REGISTRY = 'recorded_at_registry'

export const ME_PACK_EVENTS: PackEvent[] = [
  { key: ME_BOA_APPROVED, label: 'Board of Appeals approval' },
]
