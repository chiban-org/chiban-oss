import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { FactCondition } from '@/features/packs/schema/factConditions'
import type { CaseFactContext } from './caseFacts'
import { evaluateCondition } from './evaluate'
import { matchingLinks } from './linkMatch'

const PETITION_LINK = 'court_petition'

function clockLabel(ruleKey: string): string {
  const rule = ruleByKey(loadPack(), ruleKey)
  return rule.label
}

function transitionLabel(key: string): string {
  const found = (loadPack().lifecycles ?? [])
    .flatMap((l) => l.transitions)
    .find((t) => t.key === key)
  return found?.label ?? key
}

function eventLabel(key: string): string {
  return (loadPack().events ?? []).find((e) => e.key === key)?.label ?? key
}

function sentencesOf(
  cond: Extract<FactCondition, { fact: 'linked' }>,
  ctx: CaseFactContext,
  kind: { label: string; unmetText?: string } | undefined,
): string | null {
  const text = kind?.unmetText
  const general = cond.quantifier === 'none' && cond.match.targetsTransition === undefined
  if (text === undefined || !general || kind === undefined) return null
  const numbers = matchingLinks(ctx, cond, evaluateCondition)
    .hit.map((l) => l.otherNumber ?? kind.label)
    .sort((a, b) => a.localeCompare(b))
  if (numbers.length === 0) return null
  const sentences = numbers.map((n) =>
    text.replaceAll('{number}', n).replaceAll('{label}', kind.label),
  )
  return [...new Set(sentences)].join(' ')
}

function linkedReason(
  cond: Extract<FactCondition, { fact: 'linked' }>,
  ctx: CaseFactContext,
): string {
  const kind = (loadPack().linkKinds ?? []).find((k) => k.key === cond.link)
  const written = sentencesOf(cond, ctx, kind)
  if (written !== null) return written
  const target = cond.match.targetsTransition?.[0]
  if (cond.link === PETITION_LINK && cond.match.open === true && target === undefined) {
    return "A court petition is pending. Record the court's ruling first."
  }
  const name = kind?.label ?? cond.link
  return target === undefined
    ? `${name} is open.`
    : `${name} open against ${transitionLabel(target)}.`
}

export function describeUnmet(cond: FactCondition, ctx: CaseFactContext): string {
  if (cond.fact === 'clocksOpen') {
    const labels = ctx.clocks
      .filter((c) => c.status === 'running' || c.status === 'overdue')
      .map((c) => clockLabel(c.ruleKey))
    return `Open deadlines remain: ${[...new Set(labels)].join(', ')}.`
  }
  if (cond.fact === 'linked') return linkedReason(cond, ctx)
  if (cond.fact === 'event') return `${eventLabel(cond.event)} has not occurred.`
  if (cond.fact === 'hold') return `A ${cond.kind} hold is in force.`
  if (cond.fact === 'clockDeadline') return `The ${clockLabel(cond.clock)} deadline has passed.`
  return 'A condition of this move is not met.'
}
