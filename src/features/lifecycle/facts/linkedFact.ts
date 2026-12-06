import type { FactCondition } from '@/features/packs/schema/factConditions'
import type { FactContext, FactLink } from './types'

type LinkedCondition = Extract<FactCondition, { fact: 'linked' }>

function matches(link: FactLink, match: LinkedCondition['match']): boolean {
  if (link.direction !== (match.direction ?? 'incoming')) return false
  if (match.open !== undefined && (link.endedOn === null) !== match.open) return false
  if (
    match.targetsTransition !== undefined &&
    (link.targetTransition === null || !match.targetsTransition.includes(link.targetTransition))
  ) {
    return false
  }
  if (
    match.inCategory !== undefined &&
    (link.otherCategory === null || !match.inCategory.includes(link.otherCategory))
  ) {
    return false
  }
  if (
    match.inState !== undefined &&
    (link.otherState === null || !match.inState.includes(link.otherState))
  ) {
    return false
  }
  return match.event === undefined || link.otherEvents.includes(match.event)
}

export function linkedHolds(ctx: FactContext, when: LinkedCondition): boolean {
  const ofKind = ctx.links.filter((l) => l.kind === when.link)
  const hit = ofKind.filter((l) => matches(l, when.match))
  if (when.quantifier === 'any') return hit.length > 0
  if (when.quantifier === 'none') return hit.length === 0
  if (when.quantifier === 'all') return hit.length === ofKind.length
  const { gte, lte } = when.count ?? {}
  return (gte === undefined || hit.length >= gte) && (lte === undefined || hit.length <= lte)
}
