import type { FactCondition, OnlyWhen } from '@/features/packs/schema/factConditions'
import type { CaseFactContext, CaseFactLink } from './caseFacts'
import { linkedHolds } from './linkedFact'

type LinkedCondition = Extract<FactCondition, { fact: 'linked' }>
type Evaluate = (ctx: CaseFactContext, cond: OnlyWhen) => boolean

function qualifiesOn(link: CaseFactLink, qualifies: OnlyWhen | undefined, evaluate: Evaluate) {
  if (qualifies === undefined) return true
  return link.otherFacts !== undefined && evaluate(link.otherFacts, qualifies)
}

export function matchingLinks(
  ctx: CaseFactContext,
  when: LinkedCondition,
  evaluate: Evaluate,
): { ofKind: readonly CaseFactLink[]; hit: readonly CaseFactLink[] } {
  const { qualifies, shape, ...base } = when.match
  const ofKind = ctx.links.filter((l) => l.kind === when.link)
  const hit = ofKind.filter(
    (l) =>
      linkedHolds({ ...ctx, links: [l] }, { ...when, quantifier: 'any', match: base }) &&
      (shape === undefined || (l.shape ?? 'child') === shape) &&
      qualifiesOn(l, qualifies, evaluate),
  )
  return { ofKind, hit }
}

export function caseLinkedHolds(
  ctx: CaseFactContext,
  when: LinkedCondition,
  evaluate: Evaluate,
): boolean {
  const { ofKind, hit } = matchingLinks(ctx, when, evaluate)
  if (when.quantifier === 'any') return hit.length > 0
  if (when.quantifier === 'none') return hit.length === 0
  if (when.quantifier === 'all') return hit.length === ofKind.length
  const { gte, lte } = when.count ?? {}
  return (gte === undefined || hit.length >= gte) && (lte === undefined || hit.length <= lte)
}
