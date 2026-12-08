import { z } from 'zod'
import type { ClockLength, FactCondition } from '../factConditions'
import type { Lifecycle, LifecycleTransition } from '../lifecycle'
import type { PackManifestData } from '../manifest'
import { CitationSchema } from '../primitives'
import type { TransitionKeyRef } from './types'

export const ExtensionKindSchema = z.strictObject({
  key: z.string().min(1),
  label: z.string().min(1),
  actors: z.array(z.string().min(1)).min(1),
  unit: z.enum(['days', 'business_days']).optional(),
  cap: z
    .strictObject({
      count: z.number().int().positive().optional(),
      totalDays: z.number().int().positive().optional(),
      perExtensionDays: z.number().int().positive().optional(),
    })
    .optional(),
  switchesOffConsequence: z.literal(true).optional(),
  consents: z.strictObject({ parties: z.array(z.string().min(1)).min(1) }).optional(),
  revives: z.strictObject({ withinDays: z.number().int().positive() }).optional(),
  citation: CitationSchema,
})
export type ExtensionKind = z.infer<typeof ExtensionKindSchema>

export const ExtensionPoolSchema = z.strictObject({
  key: z.string().min(1),
  label: z.string().min(1),
  capDays: z.number().int().positive(),
  citation: CitationSchema,
})
export type ExtensionPool = z.infer<typeof ExtensionPoolSchema>

export const CLOCK_RULE_FIELDS = {
  extensionKinds: z.array(ExtensionKindSchema).min(1).optional(),
  extensionPool: z.string().min(1).optional(),
}
export const LENGTHS = [] as const
export const LENGTH_UNITS = [] as const
export const MANIFEST_FIELDS = {
  extensionPools: z.array(ExtensionPoolSchema).optional(),
}
export type Manifest = { extensionPools?: ExtensionPool[] }
export const TRANSITION_FIELDS = {}
export const STATE_FIELDS = {}
export const EVENT_FIELDS = {}
export const HOLD_KIND_FIELDS = {}
export const LINK_KIND_FIELDS = {}
export const FACTS = [] as const
export type Fact = never
export const FACT_NAMES = [] as const

export const EXTEND_EFFECTS: readonly string[] = ['extend_clock', 'extend_clocks']

type ClockRuleData = Extract<PackManifestData['rules'][number], { kind: 'clock' }>

function clockRules(m: PackManifestData): ClockRuleData[] {
  return m.rules.filter((r): r is ClockRuleData => r.kind === 'clock')
}

function duplicates(keys: readonly string[]): string[] {
  return [...new Set(keys.filter((k, i) => keys.indexOf(k) !== i))]
}

function ruleIssues(rule: ClockRuleData, pools: ReadonlySet<string>): string[] {
  const kinds = rule.extensionKinds ?? []
  const out: string[] = []
  if (rule.extensionPool !== undefined && !pools.has(rule.extensionPool)) {
    out.push(
      `Clock ${rule.key} names extension pool ${rule.extensionPool}, which the pack does not declare.`,
    )
  }
  if (kinds.length > 0 && !rule.extension.allowed) {
    out.push(`Clock ${rule.key} declares extension kinds but does not allow extension.`)
  }
  for (const key of duplicates(kinds.map((k) => k.key))) {
    out.push(`Clock ${rule.key} declares extension kind ${key} twice.`)
  }
  return out
}

function kindsOf(m: PackManifestData, clock: string): ReadonlySet<string> | null {
  const rules = clockRules(m).filter((r) => r.key === clock)
  if (rules.length === 0) return null
  return new Set(rules.flatMap((r) => (r.extensionKinds ?? []).map((k) => k.key)))
}

function integerFieldOf(t: LifecycleTransition, key: string): boolean {
  const fields = (t.action.extraFields as { key: string; type: string }[] | undefined) ?? []
  return fields.some((f) => f.key === key && f.type === 'integer')
}

function clocksNamed(effect: Readonly<Record<string, unknown>>): string[] {
  if (effect.type === 'extend_clock') return [effect.clock as string]
  return (effect.clocks as string[] | undefined) ?? []
}

function fractionIssues(m: PackManifestData, where: string, effect: Record<string, unknown>) {
  const fraction = effect.capFractionOf as { clock: string } | undefined
  if (fraction === undefined || kindsOf(m, fraction.clock) !== null) return []
  return [`${where} caps by clock ${fraction.clock}, which the pack does not declare.`]
}

function clockIssues(m: PackManifestData, where: string, effect: Record<string, unknown>) {
  const kind = effect.kind as string
  return clocksNamed(effect).flatMap((clock) => {
    const kinds = kindsOf(m, clock)
    if (kinds === null) return [`${where} extends clock ${clock}, which the pack does not declare.`]
    return kinds.has(kind)
      ? []
      : [`${where} extends clock ${clock} by kind ${kind}, which the clock does not declare.`]
  })
}

function daysIssues(where: string, t: LifecycleTransition, effect: Record<string, unknown>) {
  const daysField = effect.daysField as string | undefined
  const out: string[] = []
  if ((effect.days === undefined) === (daysField === undefined)) {
    out.push(`${where} must give exactly one of days and daysField.`)
  }
  if (daysField !== undefined && !integerFieldOf(t, daysField)) {
    out.push(`${where} reads days from ${daysField}, which is not an integer field of the move.`)
  }
  return out
}

function effectIssues(m: PackManifestData, where: string, t: LifecycleTransition): string[] {
  return (t.effects ?? [])
    .filter((effect) => EXTEND_EFFECTS.includes(effect.type))
    .flatMap((effect) => [
      ...clockIssues(m, where, effect),
      ...fractionIssues(m, where, effect),
      ...daysIssues(where, t, effect),
    ])
}

function lifecycleIssues(m: PackManifestData, lifecycle: Lifecycle): string[] {
  const at = `Lifecycle ${lifecycle.key}@${String(lifecycle.version)}`
  return lifecycle.transitions.flatMap((t) => effectIssues(m, `${at} move ${t.key}`, t))
}

export function issues(m: PackManifestData): string[] {
  const declared = (m.extensionPools ?? []).map((p) => p.key)
  const pools = new Set(declared)
  return [
    ...duplicates(declared).map((key) => `Extension pool ${key} is declared twice.`),
    ...clockRules(m).flatMap((r) => ruleIssues(r, pools)),
    ...(m.lifecycles ?? []).flatMap((l) => lifecycleIssues(m, l)),
  ]
}

export function transitionKeyRefs(_lifecycle: Lifecycle, _m: PackManifestData): TransitionKeyRef[] {
  return []
}

export function emittedEvents(_m: PackManifestData): string[] {
  return []
}

export function usedEvents(_m: PackManifestData): string[] {
  return []
}

export function factText(_cond: FactCondition): string | undefined {
  return undefined
}

export function lengthText(_length: ClockLength): string | undefined {
  return undefined
}
