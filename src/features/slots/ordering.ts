import type { ConfigIssue } from '@/features/config/kinds'
import { loadPack } from '@/features/packs/loadPack'
import type { OrderingSlot } from '@/features/packs/schema/slots'
import type { OrderingConstraint, OrderingSlotsBody } from './slotSettings'

function labelOf(slot: OrderingSlot, kind: string): string {
  return slot.reviewKinds.find((r) => r.key === kind)?.label ?? kind
}

function kindIssues(c: OrderingConstraint, slots: readonly OrderingSlot[]): string[] {
  const slot = slots.find((s) => s.key === c.slot)
  if (slot === undefined) return [`${c.slot} is not a review order of this state.`]
  const known = (kind: string) => slot.reviewKinds.some((r) => r.key === kind)
  const owner = (kind: string) => slots.find((s) => s.reviewKinds.some((r) => r.key === kind))
  return [c.before, c.after].flatMap((kind) => {
    if (known(kind)) return []
    const other = owner(kind)
    return other === undefined
      ? [`Review order ${slot.label} has no review ${kind}.`]
      : [
          `Review order ${slot.label} cannot order ${labelOf(other, kind)}, which belongs to ${other.label}.`,
        ]
  })
}

function shortestCycleFrom(start: string, edges: Map<string, string[]>): string[] | null {
  const previous = new Map<string, string>()
  const queue = [...(edges.get(start) ?? [])]
  for (const next of queue) previous.set(next, start)
  while (queue.length > 0) {
    const at = queue.shift() as string
    if (at === start) {
      const path = [start]
      let step = previous.get(start) as string
      while (step !== start) {
        path.unshift(step)
        step = previous.get(step) as string
      }
      return [start, ...path]
    }
    for (const next of edges.get(at) ?? []) {
      if (previous.has(next)) continue
      previous.set(next, at)
      queue.push(next)
    }
  }
  return null
}

function cycleIssue(slot: OrderingSlot, constraints: readonly OrderingConstraint[]): string[] {
  const edges = new Map<string, string[]>()
  for (const c of constraints.filter((x) => x.slot === slot.key)) {
    edges.set(c.before, [...(edges.get(c.before) ?? []), c.after])
  }
  const cycles = slot.reviewKinds
    .map((r) => shortestCycleFrom(r.key, edges))
    .filter((c): c is string[] => c !== null)
  const shortest = cycles.reduce<string[] | null>(
    (best, c) => (best === null || c.length < best.length ? c : best),
    null,
  )
  if (shortest === null) return []
  const words = shortest.map((k) => labelOf(slot, k)).join(' before ')
  return [`Review order ${slot.label} has a cycle: ${words}.`]
}

export function orderingIssues(
  constraints: readonly OrderingConstraint[],
  slots: readonly OrderingSlot[],
): string[] {
  const shaped = constraints.flatMap((c) => kindIssues(c, slots))
  if (shaped.length > 0) return shaped
  return slots.flatMap((s) => cycleIssue(s, constraints))
}

export function orderIssues(body: OrderingSlotsBody): ConfigIssue[] {
  return orderingIssues(body.constraints, loadPack().orderingSlots ?? []).map((message) => ({
    path: 'constraints',
    message,
  }))
}
