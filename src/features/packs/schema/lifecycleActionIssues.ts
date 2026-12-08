import { adjustmentAllowed } from '@/features/clocks/adjustmentKinds'
import { EFFECT_PARAMS, type EffectSpec } from '@/features/lifecycle/effects/params'
import { STEP_PARAMS, type StepAction, stepOutcomes } from '@/features/lifecycle/steps/params'
import { VOCABULARY_EFFECT_KEYS } from '@/features/lifecycle/vocabulary/keys'
import { clockRulesOf } from './conditionReferences'
import { latestClockRules } from './latestClockRules'
import type { Lifecycle, LifecycleTransition } from './lifecycle'
import type { PackManifestData } from './manifest'
import { parentEngineEvents } from './parentEvents'
import type { ClockRule } from './rules'

interface Scope {
  m: PackManifestData
  l: Lifecycle
  t: LifecycleTransition
  where: string
  clocks: ReadonlyMap<string, ClockRule>
}

function paramsIssue(
  schema: {
    safeParse(v: unknown): { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }
  },
  value: unknown,
): string | null {
  const parsed = schema.safeParse(value)
  if (parsed.success) return null
  const path = parsed.error?.issues[0]?.path.map(String).join('.') ?? ''
  return path === '' ? 'the action' : path
}

function outcomeMapIssues(s: Scope, outcomes: readonly string[] | null): string[] {
  const { t, where } = s
  if (typeof t.to !== 'object') return []
  if (outcomes === null) return [`${where} maps outcomes but ${t.action.type} returns none here`]
  const mapped = Object.keys(t.to)
  return [
    ...mapped
      .filter((o) => !outcomes.includes(o))
      .map((o) => `${where} maps outcome ${o}, which ${t.action.type} does not return`),
    ...outcomes.filter((o) => !mapped.includes(o)).map((o) => `${where} does not map outcome ${o}`),
  ]
}

function outcomeEmitIssues(s: Scope, outcomes: readonly string[] | null): string[] {
  return Object.keys(s.t.outcomeEmits ?? {})
    .filter((o) => !(outcomes ?? []).includes(o))
    .map((o) => `${s.where} emits on outcome ${o}, which ${s.t.action.type} does not return`)
}

function requestIssues(s: Scope, clock: string): string[] {
  const { l, t, where } = s
  const spec = t.operationOfLaw
  if (spec === undefined) return []
  const requested = l.transitions.some(
    (other) => other.action.type === 'review_request' && other.action.clock === clock,
  )
  return [
    ...(spec.effectiveOn === 'request_on' &&
    spec.trigger !== 'on_request_after_elapse' &&
    spec.trigger !== 'on_record'
      ? [`${where} effectiveOn request_on needs trigger on_request_after_elapse`]
      : []),
    ...(spec.trigger === 'on_record' && spec.effectiveOn !== 'request_on'
      ? [`${where}: an on_record move takes effect on its own date`]
      : []),
    ...(spec.trigger === 'on_request_after_elapse' && !requested
      ? [
          `${where} trigger on_request_after_elapse needs a review_request transition naming ${clock}`,
        ]
      : []),
  ]
}

function selectIssues(s: Scope, outcomes: readonly string[] | null): string[] {
  const { t, where } = s
  const mapped = typeof t.to === 'object' ? Object.keys(t.to) : null
  return (t.operationOfLaw?.select ?? []).flatMap((entry) => {
    const outcome = entry.outcome
    if (outcome === null) return []
    if (!(outcomes ?? []).includes(outcome)) {
      return [`${where} selects outcome ${outcome}, which ${t.action.type} does not return`]
    }
    return mapped !== null && !mapped.includes(outcome)
      ? [`${where} selects outcome ${outcome}, which is not a key of its to map`]
      : []
  })
}

function selectorIssues(s: Scope): string[] {
  const spec = s.t.operationOfLaw
  if (spec === undefined || typeof s.t.to !== 'object') return []
  const names = spec.select?.some((entry) => entry.outcome !== null) ?? false
  return names ? [] : [`${s.where} maps outcomes and needs a select that names an outcome`]
}

function requestClockIssues(s: Scope): string[] {
  const action = s.t.action
  if (action.type !== 'review_request' || typeof action.clock !== 'string') return []
  return s.clocks.has(action.clock)
    ? []
    : [`${s.where} review_request names ${action.clock}, which is not a clock rule`]
}

function lawIssues(s: Scope, outcomes: readonly string[] | null): string[] {
  const spec = s.t.operationOfLaw
  if (spec === undefined) return []
  const rule = s.clocks.get(spec.clock)
  const clockIssues =
    rule === undefined
      ? [`${s.where} fires on ${spec.clock}, which is not a clock rule`]
      : [
          ...(rule.direction === 'after'
            ? []
            : [`${s.where} fires on ${spec.clock}, which must count after its start`]),
          ...(spec.trigger === 'on_record' && rule.length.unit !== 'none'
            ? [`${s.where}: an on_record move needs ${spec.clock} to have no due date`]
            : []),
        ]
  return [
    ...clockIssues,
    ...(spec.trigger === 'on_finality' && spec.select === undefined
      ? [`${s.where} trigger on_finality needs a select`]
      : []),
    ...requestIssues(s, spec.clock),
    ...selectIssues(s, outcomes),
  ]
}

function adjustmentRefusal(rule: ClockRule, kind: 'extension' | 'tolling'): string | null {
  if (!adjustmentAllowed(rule, kind)) return 'adjustment_not_allowed'
  if (kind !== 'extension') return null
  if (!rule.extension.allowed) return 'not_extendable'
  return rule.extension.by === 'applicant_consent' ? 'consent_required' : null
}

const NO_CLOCK_EFFECTS: readonly string[] = [
  'add_decision_node',
  'reverse_fees',
  'suspend_parent',
  'resume_parent',
  'reverse_parent',
  'remand_parent',
  'supersede_parent',
  'close_related',
  'resubmission_bar',
  'restore_review_period',
  'move_parent',
]

function areaEffectIssues(s: Scope, effect: EffectSpec, at: string): string[] {
  const area = String(effect.areaKind)
  return (s.m.areaKinds ?? []).some((a) => a.key === area)
    ? []
    : [`${at} names area ${area}, which the pack does not declare`]
}

function slotEffectIssues(s: Scope, effect: EffectSpec, at: string): string[] {
  const key = String(effect.slot)
  const slot = (s.m.authoritySlots ?? []).find((x) => x.key === key)
  if (slot === undefined) return [`${at} names slot ${key}, which the pack does not declare`]
  const source = String(effect.source)
  if (slot.boundBy !== source) {
    return [`${at} binds ${key} by ${source}, which the pack binds by ${slot.boundBy}`]
  }
  const step = s.t.action.type
  return step === 'party_binding'
    ? []
    : [`${at} binds ${key} on a ${step} step; only a party_binding step records the party`]
}

function emitIssues(
  s: Scope,
  effect: EffectSpec,
  at: string,
  outcomes: readonly string[] | null,
): string[] {
  const declaredEvents = new Set((s.m.events ?? []).map((e) => e.key))
  const event = String(effect.event)
  const link = effect.link as string | undefined
  const accepted = declaredEvents.has(event) || parentEngineEvents(s.m, s.l, link).has(event)
  return [
    ...(accepted ? [] : [`${at} emits undeclared event ${event}`]),
    ...((effect.outcomes as string[] | undefined) ?? [])
      .filter((o) => !(outcomes ?? []).includes(o))
      .map((o) => `${at} names outcome ${o}, which ${s.t.action.type} does not return`),
    ...(link === undefined || (s.m.linkKinds ?? []).some((k) => k.key === link)
      ? []
      : [`${at} names link ${link}, which the pack does not declare`]),
  ]
}

function isVocabularyEffect(type: string): boolean {
  return (VOCABULARY_EFFECT_KEYS as readonly string[]).includes(type)
}

function effectIssues(s: Scope, outcomes: readonly string[] | null): string[] {
  return (s.t.effects ?? []).flatMap((effect) => {
    const at = `${s.where} effect ${effect.type}`
    const invalid = paramsIssue(EFFECT_PARAMS[effect.type], effect)
    if (invalid !== null) return [`${at} params are invalid at ${invalid}`]
    if (effect.type === 'emit_on_parent') return emitIssues(s, effect, at, outcomes)
    if (NO_CLOCK_EFFECTS.includes(effect.type) || isVocabularyEffect(effect.type)) return []
    if (effect.type === 'supersede') {
      const known = new Set(s.l.transitions.map((x) => x.key))
      return (effect.transitions as string[])
        .filter((k) => !known.has(k))
        .map((k) => `${at} names transition ${k}, which the lifecycle does not declare`)
    }
    if (effect.type === 'set_parcel_area') return areaEffectIssues(s, effect, at)
    if (effect.type === 'bind_slot') return slotEffectIssues(s, effect, at)
    if (effect.type === 'place_hold' || effect.type === 'release_hold') {
      const kind = String(effect.holdKind)
      return (s.m.holdKinds ?? []).some((k) => k.key === kind)
        ? []
        : [`${at} names holdKind ${kind}, which the pack does not declare`]
    }
    const clock = String(effect.clock)
    const rule = s.clocks.get(clock)
    if (rule === undefined) return [`${at} names ${clock}, which is not a clock rule`]
    if (effect.type !== 'adjust_clock') return []
    const kind = effect.kind as 'extension' | 'tolling'
    const refusal = adjustmentRefusal(rule, kind)
    return refusal === null ? [] : [`${at} kind ${kind} is refused by ${clock}: ${refusal}`]
  })
}

function transitionIssues(s: Scope): string[] {
  const invalid = paramsIssue(STEP_PARAMS[s.t.action.type], s.t.action)
  if (invalid !== null) {
    return [`${s.where} action ${s.t.action.type} params are invalid at ${invalid}`]
  }
  const outcomes = stepOutcomes(s.t.action)
  return [
    ...outcomeMapIssues(s, outcomes),
    ...outcomeEmitIssues(s, outcomes),
    ...selectorIssues(s),
    ...requestClockIssues(s),
    ...lawIssues(s, outcomes),
    ...effectIssues(s, outcomes),
  ]
}

export function lifecycleActionIssues(m: PackManifestData): string[] {
  const clocks = new Map(latestClockRules(clockRulesOf(m)).map((r) => [r.key, r]))
  return (m.lifecycles ?? []).flatMap((l) =>
    l.transitions.flatMap((t) =>
      transitionIssues({
        m,
        l,
        t,
        clocks,
        where: `lifecycle ${l.key}@${l.version}: transition ${t.key}`,
      }),
    ),
  )
}
