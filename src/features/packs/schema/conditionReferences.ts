import { ENGINE_EVENTS } from '@/features/lifecycle/events/engineEvents'
import { clockFactConditions } from './clockFacts'
import { type FactCondition, flattenConditions, type OnlyWhen } from './factConditions'
import { type LifecycleTransition, RESERVED_EVENTS } from './lifecycle'
import { shapeOf } from './linkKindFields'
import type { PackManifestData } from './manifest'
import type { ClockRule } from './rules'
import { vocabularyEmittedEvents, vocabularyUsedEvents } from './vocabulary'

function withQualifying(c: FactCondition): FactCondition[] {
  if (c.fact !== 'linked' || c.match.qualifies === undefined) return [c]
  return [c, ...flattenConditions(c.match.qualifies).flatMap(withQualifying)]
}

export function conditionsWithin(onlyWhen: OnlyWhen | undefined): FactCondition[] {
  return flattenConditions(onlyWhen).flatMap(withQualifying)
}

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
  return new Set([
    ...(m.lifecycles ?? []).flatMap((l) => l.transitions.flatMap(transitionEmits)),
    ...vocabularyEmittedEvents(m),
  ])
}

export function acceptedEvents(m: PackManifestData): ReadonlySet<string> {
  return new Set<string>([
    ...RESERVED_EVENTS,
    ...Object.values(ENGINE_EVENTS).flat(),
    ...emittedEvents(m),
  ])
}

function eventOfFact(c: FactCondition): string[] {
  if (c.fact === 'linked') return c.match.event === undefined ? [] : [c.match.event]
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

function phaseFourConditions(m: PackManifestData): OnlyWhen[] {
  return [
    ...m.rules.flatMap((r) =>
      r.kind === 'gate' && r.condition !== undefined ? [r.condition] : [],
    ),
    ...(m.holdKinds ?? []).flatMap((k) => (k.requires === undefined ? [] : [k.requires])),
    ...(m.linkKinds ?? []).flatMap((k) =>
      [k.delivers?.to, ...(k.holdsReach ?? []).map((r) => r.to)].flatMap((to) =>
        to?.qualifies === undefined ? [] : [to.qualifies],
      ),
    ),
  ]
}

function phaseFourEventKeys(m: PackManifestData): string[] {
  return [
    ...(m.vestingKinds ?? []).flatMap((v) => [
      ...v.fixedBy.map((f) => f.event),
      ...(v.endedBy ?? []),
    ]),
    ...(m.holdKinds ?? []).flatMap((k) => k.releaseOn?.events ?? []),
    ...(m.linkKinds ?? []).flatMap((k) => k.delivers?.events ?? []),
    ...(m.lifecycles ?? []).flatMap((l) =>
      l.transitions.flatMap((t) =>
        t.action.type === 'elect_version'
          ? ((t.action.reopenedBy as string[] | undefined) ?? [])
          : [],
      ),
    ),
  ]
}

export function usedEvents(m: PackManifestData): ReadonlySet<string> {
  const rules = clockRulesOf(m)
  const keys = new Set<string>([
    ...rules.flatMap(clockEventKeys),
    ...phaseFourEventKeys(m),
    ...vocabularyUsedEvents(m),
  ])
  const conditions = [
    ...rules.flatMap(clockFactConditions),
    ...[
      ...lifecycleConditions(m),
      ...phaseFourConditions(m),
      ...(m.disclosure ?? []).map((d) => d.disclosable),
    ].flatMap(conditionsWithin),
  ]
  for (const c of conditions) for (const key of eventOfFact(c)) keys.add(key)
  return keys
}

function slotIssue(c: Extract<FactCondition, { fact: 'slot' }>, m: PackManifestData) {
  const slot = (m.authoritySlots ?? []).find((s) => s.key === c.slot)
  if (slot === undefined) return `names slot ${c.slot}, which the pack does not declare`
  if (c.boundBy !== undefined && c.boundBy !== slot.boundBy) {
    return `names slot ${c.slot} bound by ${c.boundBy}, which the pack binds by ${slot.boundBy}`
  }
  if (c.boardType !== undefined && !slot.boardTypes.includes(c.boardType)) {
    return `names board type ${c.boardType}, which slot ${c.slot} does not allow`
  }
  const effects = (slot.legalEffects ?? []).map((e) => e.key)
  if (c.legalEffect !== undefined && !effects.includes(c.legalEffect)) {
    return `names legal effect ${c.legalEffect}, which slot ${c.slot} does not declare`
  }
  return null
}

function linkShapeIssue(c: Extract<FactCondition, { fact: 'linked' }>, m: PackManifestData) {
  const kind = (m.linkKinds ?? []).find((k) => k.key === c.link)
  if (kind === undefined || c.match.shape === undefined || c.match.shape === shapeOf(kind)) {
    return null
  }
  return `names shape ${c.match.shape}, which link kind ${c.link} does not have`
}

type LinkedCondition = Extract<FactCondition, { fact: 'linked' }>

function otherEnds(c: LinkedCondition, kind: { from: string; to: string }): string[] {
  if (c.match.direction === 'outgoing') return [kind.to]
  if (c.match.direction === 'incoming') return [kind.from]
  return [...new Set([kind.from, kind.to])]
}

function lifecyclesOf(m: PackManifestData, caseKinds: readonly string[]) {
  return (m.lifecycles ?? []).filter((l) => caseKinds.includes(l.caseKind))
}

function linkMatchIssue(c: LinkedCondition, m: PackManifestData): string | null {
  const kind = (m.linkKinds ?? []).find((k) => k.key === c.link)
  if (kind === undefined) return null
  if (c.match.targetsTransition !== undefined && kind.targetsMove !== true) {
    return `names link ${c.link} with targetsTransition, which does not declare targetsMove`
  }
  const ends = otherEnds(c, kind)
  const states = new Set(lifecyclesOf(m, ends).flatMap((l) => l.states.map((s) => s.key)))
  const state = (c.match.inState ?? []).find((s) => !states.has(s))
  if (state !== undefined) {
    return `names state ${state}, which no ${ends.join(' or ')} lifecycle at the other end of link kind ${c.link} declares`
  }
  const moves = new Set(lifecyclesOf(m, [kind.to]).flatMap((l) => l.transitions.map((t) => t.key)))
  const move = (c.match.targetsTransition ?? []).find((t) => !moves.has(t))
  return move === undefined
    ? null
    : `names targeted move ${move}, which no ${kind.to} lifecycle at the target of link kind ${c.link} declares`
}

function declaredKindIssue(c: FactCondition, m: PackManifestData): string | null {
  if (c.fact === 'bound' && !m.rules.some((r) => r.key === c.rule)) {
    return `names rule ${c.rule}, which the pack does not declare`
  }
  if (c.fact === 'hold' && !(m.holdKinds ?? []).some((k) => k.key === c.kind)) {
    return `names hold kind ${c.kind}, which the pack does not declare`
  }
  return c.fact === 'linked' ? (linkShapeIssue(c, m) ?? linkMatchIssue(c, m)) : null
}

function caseFactIssue(c: FactCondition, m: PackManifestData): string | null {
  if (c.fact === 'slot') return slotIssue(c, m)
  if (c.fact === 'ordered' && !(m.orderingSlots ?? []).some((s) => s.key === c.slot)) {
    return `names ordering slot ${c.slot}, which the pack does not declare`
  }
  if (c.fact === 'vesting' && !(m.vestingKinds ?? []).some((v) => v.key === c.kind)) {
    return `names vesting kind ${c.kind}, which the pack does not declare`
  }
  const areas = new Set((m.areaKinds ?? []).map((a) => a.key))
  const unknownArea = c.fact === 'parcelArea' ? c.in.find((a) => !areas.has(a)) : undefined
  return unknownArea === undefined
    ? declaredKindIssue(c, m)
    : `names area ${unknownArea}, which the pack does not declare`
}

function referenceIssue(c: FactCondition, m: PackManifestData, accepted: ReadonlySet<string>) {
  if (c.fact === 'switch' && !(m.switches ?? []).some((s) => s.key === c.key)) {
    return `names undeclared switch ${c.key}`
  }
  if (c.fact === 'clock' && !clockRulesOf(m).some((r) => r.key === c.clock)) {
    return `names clock ${c.clock}, which is not a clock rule`
  }
  const unemitted = eventOfFact(c).find((event) => !accepted.has(event))
  if (unemitted !== undefined) return `names event ${unemitted}, which nothing emits`
  return caseFactIssue(c, m)
}

function qualifiedLink(c: FactCondition): c is LinkedCondition {
  return c.fact === 'linked' && c.match.qualifies !== undefined
}

function nestedQualifiesIssues(c: FactCondition): string[] {
  if (!qualifiedLink(c)) return []
  return flattenConditions(c.match.qualifies)
    .filter(qualifiedLink)
    .map(
      (inner) =>
        `names link kind ${inner.link} with match.qualifies inside the match.qualifies of link kind ${c.link}; only one linked case is read`,
    )
}

export function conditionIssues(
  where: string,
  onlyWhen: OnlyWhen | undefined,
  m: PackManifestData,
): string[] {
  const accepted = acceptedEvents(m)
  return conditionsWithin(onlyWhen).flatMap((c) => {
    const issue = referenceIssue(c, m, accepted)
    return [...(issue === null ? [] : [issue]), ...nestedQualifiesIssues(c)].map(
      (text) => `${where} condition ${text}`,
    )
  })
}
