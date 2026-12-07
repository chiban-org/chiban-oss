import { latestLifecycle } from '@/features/lifecycle/choose/lifecycleFor'
import { loadPack } from '@/features/packs/loadPack'
import { activePack } from '@/features/packs/registry'
import type { LifecycleTransition } from '@/features/packs/schema'

export const OPENING_COPY = 'This appeal was opened when it was filed.'
export const RESOLUTION_COPY = "Record the appeal outcome on the permit's Appeals panel."
export const BOARD_VOTE_COPY = "Record this vote on the board's decision page."
export const COURT_RULING_COPY = "Record the court's ruling in the Court rulings section."

const RESOLVING_PURPOSES: readonly string[] = ['uphold', 'overturn']

function fromStates(t: Pick<LifecycleTransition, 'from'>): string[] {
  return Array.isArray(t.from) ? [...t.from].sort() : [t.from]
}

function sameFrom(a: LifecycleTransition, b: LifecycleTransition): boolean {
  return fromStates(a).join('|') === fromStates(b).join('|')
}

export function isOpeningMove(t: LifecycleTransition): boolean {
  return activePack().appealRoutes.some((r) => {
    if (r.lifecycle === undefined || r.openWith !== t.key) return false
    const opening = latestLifecycle(loadPack(), r.lifecycle)?.transitions.find(
      (o) => o.key === r.openWith,
    )
    return opening !== undefined && sameFrom(opening, t)
  })
}

export function writesDecisionNode(t: LifecycleTransition): boolean {
  return (t.effects ?? []).some((e) => e.type === 'add_decision_node')
}

export function appealOwnedMoveCopy(t: LifecycleTransition): string | null {
  if (isOpeningMove(t)) return OPENING_COPY
  if (t.purpose !== undefined && RESOLVING_PURPOSES.includes(t.purpose)) return RESOLUTION_COPY
  if (t.action.type === 'body_vote' && writesDecisionNode(t)) return BOARD_VOTE_COPY
  if (t.action.type === 'court_ruling') return COURT_RULING_COPY
  return null
}
