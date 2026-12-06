import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { FactCondition } from '@/features/packs/schema/factConditions'
import type { FactContext } from './types'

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

function linkedReason(cond: Extract<FactCondition, { fact: 'linked' }>): string {
  const kind = (loadPack().linkKinds ?? []).find((k) => k.key === cond.link)
  const target = cond.match.targetsTransition?.[0]
  if (cond.link === PETITION_LINK && cond.match.open === true && target === undefined) {
    return "A court petition is pending. Record the court's ruling first."
  }
  const name = kind?.label ?? cond.link
  return target === undefined
    ? `${name} is open.`
    : `${name} open against ${transitionLabel(target)}.`
}

export function describeUnmet(cond: FactCondition, ctx: FactContext): string {
  if (cond.fact === 'clocksOpen') {
    const labels = ctx.clocks
      .filter((c) => c.status === 'running' || c.status === 'overdue')
      .map((c) => clockLabel(c.ruleKey))
    return `Open deadlines remain: ${[...new Set(labels)].join(', ')}.`
  }
  if (cond.fact === 'linked') return linkedReason(cond)
  if (cond.fact === 'event') return `${eventLabel(cond.event)} has not occurred.`
  if (cond.fact === 'hold') return `A ${cond.kind} hold is in force.`
  if (cond.fact === 'clockDeadline') return `The ${clockLabel(cond.clock)} deadline has passed.`
  return 'A condition of this move is not met.'
}
