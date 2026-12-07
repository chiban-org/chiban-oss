import { checkbox } from '@/features/input/schemas'
import { loadPack } from '@/features/packs/loadPack'
import type { OrderingSlot } from '@/features/packs/schema/slots'
import type { OrderingConstraint, OrderingSlotsBody } from './slotSettings'

export interface OrderingPair {
  slot: OrderingSlot
  before: { key: string; label: string }
  after: { key: string; label: string }
  name: string
}

export function orderingPairs(): OrderingPair[] {
  return (loadPack().orderingSlots ?? []).flatMap((slot) =>
    slot.reviewKinds.flatMap((before) =>
      slot.reviewKinds
        .filter((after) => after.key !== before.key)
        .map((after) => ({ slot, before, after, name: `${slot.key}|${before.key}|${after.key}` })),
    ),
  )
}

const ticked = checkbox()

export function orderingBodyOf(values: Record<string, unknown>): OrderingSlotsBody {
  const constraints: OrderingConstraint[] = orderingPairs()
    .filter((p) => ticked.safeParse(values[p.name]).data === true)
    .map((p) => ({ slot: p.slot.key, before: p.before.key, after: p.after.key }))
  return { key: 'default', constraints }
}
