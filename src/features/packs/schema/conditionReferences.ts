import { APPLICATION_EVENTS } from '@/features/lifecycle/events/applicationEvents'
import { clockFactConditions } from './clockFacts'
import { type FactCondition, flattenConditions, type OnlyWhen } from './factConditions'
import { type LifecycleTransition, RESERVED_EVENTS } from './lifecycle'
import type { PackManifestData } from './manifest'
import type { ClockRule } from './rules'
import { LEGACY_ENGINE_EVENTS } from './startEvents'

export function clockRulesOf(m: PackManifestData): ClockRule[] {
  return m.rules.filter((r): r is ClockRule => r.kind === 'clock')
}

function transitionEmits(t: LifecycleTransition): string[] {
  const onParent = (t.effects ?? []).flatMap((e) =>
    e.type === 'emit_on_parent' && typeof e.event === 'string' ? [e.event] : [],
  )
  return [...(t.emits ?? []), ...Object.values(t.outcomeEmits ?? {}).flat(), ...onParent]
}

export function emittedEvents(m: PackManifestData): ReadonlySet<string> {
  return new Set((m.lifecycles ?? []).flatMap((l) => l.transitions.flatMap(transitionEmits)))
}

export function acceptedEvents(m: PackManifestData): ReadonlySet<string> {
  return new Set<string>([
    ...RESERVED_EVENTS,
    ...LEGACY_ENGINE_EVENTS,
    ...APPLICATION_EVENTS,
    ...emittedEvents(m),
  ])
}

function eventOfFact(c: FactCondition): string[] {
  return c.fact === 'event' || c.fact === 'eventDate' ? [c.event] : []
}

function clockEventKeys(rule: ClockRule): string[] {
  const cancelledBy =
    rule.cancelledBy === undefined
      ? []
      : [typeof rule.cancelledBy === 'string' ? rule.cancelledBy : rule.cancelledBy.event]
  const satisfiedBy =
    rule.satisfiedBy === undefined
      ? []
      : Array.isArray(rule.satisfiedBy)
        ? rule.satisfiedBy
        : rule.satisfiedBy.allOf
  return [rule.startEvent, ...cancelledBy, ...satisfiedBy]
}

function lifecycleConditions(m: PackManifestData): OnlyWhen[] {
  return (m.lifecycles ?? []).flatMap((l) =>
    l.transitions.flatMap((t) => [
      ...(t.when === undefined ? [] : [t.when]),
      ...(t.operationOfLaw?.precondition === undefined ? [] : [t.operationOfLaw.precondition]),
      ...(t.operationOfLaw?.select ?? []).map((s) => s.when),
    ]),
  )
}

export function usedEvents(m: PackManifestData): ReadonlySet<string> {
  const rules = clockRulesOf(m)
  const keys = new Set<string>(rules.flatMap(clockEventKeys))
  const conditions = [
    ...rules.flatMap(clockFactConditions),
    ...lifecycleConditions(m).flatMap((when) => flattenConditions(when)),
  ]
  for (const c of conditions) for (const key of eventOfFact(c)) keys.add(key)
  return keys
}

function referenceIssue(c: FactCondition, m: PackManifestData, accepted: ReadonlySet<string>) {
  if (c.fact === 'switch' && !(m.switches ?? []).some((s) => s.key === c.key)) {
    return `names undeclared switch ${c.key}`
  }
  if (c.fact === 'clock' && !clockRulesOf(m).some((r) => r.key === c.clock)) {
    return `names clock ${c.clock}, which is not a clock rule`
  }
  if ((c.fact === 'event' || c.fact === 'eventDate') && !accepted.has(c.event)) {
    return `names event ${c.event}, which nothing emits`
  }
  return null
}

export function conditionIssues(
  where: string,
  onlyWhen: OnlyWhen | undefined,
  m: PackManifestData,
): string[] {
  const accepted = acceptedEvents(m)
  return flattenConditions(onlyWhen).flatMap((c) => {
    const issue = referenceIssue(c, m, accepted)
    return issue === null ? [] : [`${where} condition ${issue}`]
  })
}
