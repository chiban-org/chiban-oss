import { AppError, ErrorIds } from '@/constants/errorIds'
import type { FactCondition, OnlyWhen } from '@/features/packs/schema/factConditions'
import type { LinkShape } from '@/features/packs/schema/linkKindFields'
import type { CaseFactContext, CaseFactLink } from './caseFacts'
import { linkedHolds } from './linkedFact'

type LinkedCondition = Extract<FactCondition, { fact: 'linked' }>
type Evaluate = (ctx: CaseFactContext, cond: OnlyWhen) => boolean

function notLoaded(what: string): never {
  throw new AppError(ErrorIds.DB_INVARIANT, `not loaded: ${what}`)
}

function qualifiesOn(
  ctx: CaseFactContext,
  link: CaseFactLink,
  qualifies: OnlyWhen | undefined,
  evaluate: Evaluate,
) {
  if (qualifies === undefined) return true
  const other = link.otherFacts ?? notLoaded('qualifies')
  return evaluate({ ...other, moveOn: ctx.moveOn ?? other.moveOn }, qualifies)
}

function shapedAs(link: CaseFactLink, shape: LinkShape | undefined) {
  return shape === undefined || (link.shape ?? notLoaded('shape')) === shape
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
      shapedAs(l, shape) &&
      qualifiesOn(ctx, l, qualifies, evaluate),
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
