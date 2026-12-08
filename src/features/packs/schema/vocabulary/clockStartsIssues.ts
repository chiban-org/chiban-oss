import type { ClockLength } from '../factConditions'
import type { Lifecycle, LifecycleTransition } from '../lifecycle'
import type { PackManifestData } from '../manifest'
import type { ClockRule } from '../rules'
import type { TransitionKeyRef } from './types'

interface FieldShape {
  key: string
  type: string
  required?: boolean
  options?: readonly { value: string }[]
}

export const LIST_EFFECT = 'start_clocks_from_list'

function clockRules(m: PackManifestData): ClockRule[] {
  return m.rules.filter((r): r is ClockRule => r.kind === 'clock')
}

function transitionsOf(m: PackManifestData): LifecycleTransition[] {
  return (m.lifecycles ?? []).flatMap((l) => l.transitions)
}

export function extraFieldsOf(t: LifecycleTransition): FieldShape[] {
  const fields = (t.action as { extraFields?: unknown }).extraFields
  return Array.isArray(fields) ? (fields as FieldShape[]) : []
}

function hasField(t: LifecycleTransition, key: string, type: string): boolean {
  return extraFieldsOf(t).some((f) => f.key === key && f.type === type)
}

export function emitsEvent(t: LifecycleTransition, event: string): boolean {
  const outcomes = Object.values(t.outcomeEmits ?? {}).flat()
  return [...(t.emits ?? []), ...outcomes].includes(event)
}

export function listEffectsOf(
  t: LifecycleTransition,
): { rule: string; field: string; transition: LifecycleTransition }[] {
  return (t.effects ?? []).flatMap((e) => {
    const spec = e as { type: string; rule?: unknown; field?: unknown }
    if (spec.type !== LIST_EFFECT) return []
    if (typeof spec.rule !== 'string' || typeof spec.field !== 'string') return []
    return [{ rule: spec.rule, field: spec.field, transition: t }]
  })
}

function payloadLengthIssues(rule: ClockRule, m: PackManifestData): string[] {
  const length = rule.length
  if (length.unit !== 'from_payload') return []
  const t = transitionsOf(m).find((x) => x.key === length.transition)
  if (t === undefined)
    return [
      `clock ${rule.key}: length names transition ${length.transition}, which no lifecycle declares`,
    ]
  return [
    ...(emitsEvent(t, rule.startEvent)
      ? []
      : [`clock ${rule.key}: transition ${t.key} does not emit ${rule.startEvent}`]),
    ...(hasField(t, length.field, 'date')
      ? []
      : [`clock ${rule.key}: field ${length.field} is not a date field of ${t.key}`]),
  ]
}

function startersOf(rule: ClockRule, m: PackManifestData): LifecycleTransition[] {
  return transitionsOf(m).filter((t) => emitsEvent(t, rule.startEvent))
}

function startFieldIssues(rule: ClockRule, m: PackManifestData): string[] {
  const starters = startersOf(rule, m)
  const out: string[] = []
  const need = (field: string, type: string, what: string) => {
    if (!starters.some((t) => hasField(t, field, type))) {
      out.push(
        `clock ${rule.key}: ${what} ${field} is not a ${type} field of a move that emits ${rule.startEvent}`,
      )
    }
  }
  if (rule.startFrom !== undefined) need(rule.startFrom.field, 'date', 'startFrom')
  if (rule.startAt !== undefined) {
    need(rule.startAt.dateField, 'date', 'startAt.dateField')
    need(rule.startAt.timeField, 'text', 'startAt.timeField')
  }
  if (rule.deliveryOffset !== undefined)
    need(rule.deliveryOffset.field, 'select', 'deliveryOffset.field')
  if (rule.length.unit === 'hours' && rule.startAt === undefined) {
    out.push(`clock ${rule.key}: an hours length needs startAt`)
  }
  if (rule.cutoff !== undefined && rule.startAt === undefined) {
    out.push(`clock ${rule.key}: a cutoff needs startAt`)
  }
  return out
}

function hoursIssues(rule: ClockRule): string[] {
  if (rule.length.unit !== 'hours') return []
  const refused = [
    ...(rule.cutoff === undefined ? [] : ['a cutoff']),
    ...(rule.deliveryOffset === undefined ? [] : ['a deliveryOffset']),
    ...(rule.direction === 'before' ? ['direction before'] : []),
  ]
  return refused.map((what) => `clock ${rule.key}: an hours length cannot take ${what}`)
}

function deliveryIssues(rule: ClockRule, m: PackManifestData): string[] {
  const offset = rule.deliveryOffset
  if (offset === undefined) return []
  const listed = new Set(Object.keys(offset.days))
  const unlisted = startersOf(rule, m)
    .flatMap((t) => extraFieldsOf(t).filter((f) => f.key === offset.field))
    .flatMap((f) => (f.options ?? []).map((o) => o.value))
    .filter((v) => !listed.has(v))
  return [...new Set(unlisted)].map(
    (v) =>
      `clock ${rule.key}: deliveryOffset.field offers ${v}, which deliveryOffset.days does not list`,
  )
}

function barIssues(rule: ClockRule, m: PackManifestData): string[] {
  const keys = new Set(transitionsOf(m).map((t) => t.key))
  const bars = rule.bars ?? []
  const barred = rule.consequence.kind === 'enforcement_barred'
  return [
    ...bars
      .filter((k) => !keys.has(k))
      .map((k) => `clock ${rule.key}: bars ${k}, which no lifecycle declares`),
    ...(bars.length > 0 && !barred
      ? [`clock ${rule.key}: bars moves but its consequence is not enforcement_barred`]
      : []),
    ...(bars.length === 0 && barred
      ? [`clock ${rule.key}: consequence enforcement_barred needs bars`]
      : []),
  ]
}

function optionUnitIssues(rule: ClockRule, m: PackManifestData): string[] {
  const length = rule.length
  if (length.unit !== 'days_or_business_days') return []
  const option = length.businessDaysWhen.option
  const declared = m.localOptions.options.some((o) => o.key === option)
  return declared
    ? []
    : [`clock ${rule.key}: businessDaysWhen names undeclared local option ${option}`]
}

function listEffectIssues(m: PackManifestData): string[] {
  const rules = clockRules(m)
  return transitionsOf(m)
    .flatMap(listEffectsOf)
    .flatMap(({ rule, field, transition }) => {
      const found = rules.find((r) => r.key === rule)
      const where = `transition ${transition.key}: ${LIST_EFFECT}`
      return [
        ...(found === undefined
          ? [`${where} names clock ${rule}, which the pack does not declare`]
          : []),
        ...(found !== undefined && found.length.unit !== 'stated_date'
          ? [`${where} names clock ${rule}, whose length is not stated_date`]
          : []),
        ...(hasField(transition, field, 'textarea')
          ? []
          : [`${where} field ${field} is not a textarea of the move`]),
      ]
    })
}

function instanceFieldIssues(m: PackManifestData): string[] {
  return transitionsOf(m).flatMap((t) => {
    const key = t.instanceField
    if (key === undefined) return []
    const required = extraFieldsOf(t).some((f) => f.key === key && f.required === true)
    return required
      ? []
      : [`transition ${t.key}: instanceField ${key} is not a required field of the move`]
  })
}

export function clockStartIssues(m: PackManifestData): string[] {
  return [
    ...clockRules(m).flatMap((r) => [
      ...payloadLengthIssues(r, m),
      ...startFieldIssues(r, m),
      ...hoursIssues(r),
      ...deliveryIssues(r, m),
      ...barIssues(r, m),
      ...optionUnitIssues(r, m),
    ]),
    ...listEffectIssues(m),
    ...instanceFieldIssues(m),
  ]
}

export function clockStartKeyRefs(lifecycle: Lifecycle, m: PackManifestData): TransitionKeyRef[] {
  const own = new Set(lifecycle.transitions.map((t) => t.key))
  return clockRules(m).flatMap((r) => {
    const bars = (r.bars ?? []).map((key) => ({ key, site: `clock ${r.key} bars` }))
    const length =
      r.length.unit === 'from_payload'
        ? [{ key: r.length.transition, site: `clock ${r.key} length` }]
        : []
    return [...bars, ...length].filter((ref) => own.has(ref.key))
  })
}

export function listRuleStartEvents(m: PackManifestData): string[] {
  const named = new Set(
    transitionsOf(m)
      .flatMap(listEffectsOf)
      .map((e) => e.rule),
  )
  return clockRules(m)
    .filter((r) => named.has(r.key))
    .map((r) => r.startEvent)
}

export function unitWords(unit: 'days' | 'business_days' | 'months'): string {
  return unit === 'business_days' ? 'business days' : unit
}

export function startLengthText(length: ClockLength): string | undefined {
  if (length.unit === 'hours')
    return `${String(length.value)} ${length.value === 1 ? 'hour' : 'hours'}`
  if (length.unit === 'from_payload') {
    const { unit, value } = length.ceiling
    return `The date stated on the move, but no later than ${String(value)} ${unitWords(unit)}`
  }
  return undefined
}
