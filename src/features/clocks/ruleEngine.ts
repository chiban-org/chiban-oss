import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DueInput } from '@/features/clocks/computeDue'
import { computeDue, type DueResult } from '@/features/clocks/computeDue'
import { calendarPolicy, type TownCalendar } from '@/features/clocks/townCalendar'
import type { ProjectFacts } from '@/features/forms/validateSubmission'
import {
  evaluateCondition as evaluateFact,
  factContextOf,
} from '@/features/lifecycle/facts/evaluate'
import type { FactContext } from '@/features/lifecycle/facts/types'
import type {
  ClockRule,
  FactCondition,
  OnlyWhen,
  PackRule,
  StartEvent,
} from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

export interface ResolvedLength {
  unit: 'days' | 'months' | 'business_days'
  value: number
  source: 'pack_rule' | 'town_setting'
  packDefault: number
}

export function onlyWhenConditions(onlyWhen: OnlyWhen | undefined): readonly FactCondition[] {
  if (onlyWhen === undefined) return []
  return Array.isArray(onlyWhen) ? onlyWhen : [onlyWhen]
}

function onlyWhenMatches(onlyWhen: OnlyWhen, facts: ProjectFacts): boolean {
  return evaluateFact(factContextOf(facts), onlyWhen)
}

export function factMatches(when: FactCondition, facts: ProjectFacts): boolean {
  return evaluateFact(factContextOf(facts), when)
}

export function settingDefault(setting: PackRule | null): number {
  return setting?.overridePolicy.policy === 'delegated_choice' ? setting.overridePolicy.default : 0
}

export function resolveRuleLength(
  rule: ClockRule,
  facts: ProjectFacts,
  setting: PackRule | null,
  townValue: number | undefined,
): ResolvedLength {
  return resolveRuleLengthIn(rule, factContextOf(facts), setting, townValue)
}

export function resolveRuleLengthIn(
  rule: ClockRule,
  ctx: FactContext,
  setting: PackRule | null,
  townValue: number | undefined,
): ResolvedLength {
  const length = rule.length
  if ('fromSetting' in length) {
    const fallback = settingDefault(setting)
    return {
      unit: length.unit,
      value: townValue ?? fallback,
      source: townValue === undefined ? 'pack_rule' : 'town_setting',
      packDefault: fallback,
    }
  }
  if ('cases' in length) {
    const hit = length.cases.find((c) => evaluateFact(ctx, c.when))
    const value = hit?.value ?? length.otherwise
    return { unit: length.unit, value, source: 'pack_rule', packDefault: value }
  }
  if (
    length.unit === 'stated_date' ||
    length.unit === 'none' ||
    length.unit === 'hours' ||
    length.unit === 'from_payload'
  ) {
    throw new AppError(ErrorIds.PACK_INVALID, 'This rule has no length counted in days', {
      key: rule.key,
    })
  }
  const unit = calendarUnit(length.unit)
  if (townValue !== undefined && hasLocalBound(rule)) {
    return {
      unit,
      value: townValue,
      source: 'town_setting',
      packDefault: length.value,
    }
  }
  return { unit, value: length.value, source: 'pack_rule', packDefault: length.value }
}

export function calendarUnit(
  unit: 'days' | 'months' | 'business_days' | 'days_or_business_days',
): 'days' | 'months' | 'business_days' {
  return unit === 'days_or_business_days' ? 'days' : unit
}

export function hasLocalBound(rule: ClockRule): boolean {
  return rule.overridePolicy.policy === 'minimum' || rule.overridePolicy.policy === 'maximum'
}

export function dueInputFor(
  rule: ClockRule,
  length: { unit: 'days' | 'months' | 'business_days'; value: number },
  start: CivilDate,
  calendar: TownCalendar,
  profile: string | null = rule.countingProfile ?? null,
): DueInput {
  return {
    start,
    length,
    direction: rule.direction,
    clockType: rule.clockType,
    holidays: calendar.asOf(start),
    policy: calendarPolicy(calendar, profile),
    ...(rule.continuous === true ? { continuous: true as const } : {}),
    ...(rule.closureRelief === false ? { officeClosureRelief: false as const } : {}),
  }
}

export function computeRuleDue(
  rule: ClockRule,
  length: { unit: 'days' | 'months' | 'business_days'; value: number },
  start: CivilDate,
  calendar: TownCalendar,
): DueResult {
  return computeDue(dueInputFor(rule, length, start, calendar))
}

interface EventSelection {
  event: StartEvent
  bound: ReadonlySet<string>
  facts: ProjectFacts | undefined
  hearingDependent: boolean
}

function selectRules(rules: readonly PackRule[], s: EventSelection): ClockRule[] {
  const best = new Map<string, ClockRule>()
  for (const r of rules) {
    if (r.kind !== 'clock' || r.startEvent !== s.event || !s.bound.has(r.key)) continue
    if ((r.onlyIfHearingScheduled === true) !== s.hearingDependent) continue
    if (
      r.onlyWhen !== undefined &&
      (s.facts === undefined || !onlyWhenMatches(r.onlyWhen, s.facts))
    )
      continue
    const held = best.get(r.key)
    if (held === undefined || r.version > held.version) best.set(r.key, r)
  }
  return [...best.values()]
}

export function rulesForEvent(
  rules: readonly PackRule[],
  event: StartEvent,
  bound: ReadonlySet<string>,
  facts?: ProjectFacts,
): ClockRule[] {
  return selectRules(rules, { event, bound, facts, hearingDependent: false })
}

export function hearingDependentRulesForEvent(
  rules: readonly PackRule[],
  event: StartEvent,
  bound: ReadonlySet<string>,
  facts?: ProjectFacts,
): ClockRule[] {
  return selectRules(rules, { event, bound, facts, hearingDependent: true })
}

function cancelEvent(rule: ClockRule): StartEvent | undefined {
  const by = rule.cancelledBy
  return typeof by === 'object' ? by.event : by
}

function cancelsOn(rule: ClockRule, event: StartEvent, facts: ProjectFacts | undefined): boolean {
  const by = rule.cancelledBy
  if (typeof by !== 'object') return by === event
  return by.event === event && facts !== undefined && onlyWhenMatches(by.onlyWhen, facts)
}

export function eventMovesClocks(rules: readonly PackRule[], event: StartEvent): boolean {
  return rules.some(
    (r) => r.kind === 'clock' && (r.startEvent === event || cancelEvent(r) === event),
  )
}

export function keysCancelledBy(
  rules: readonly PackRule[],
  event: StartEvent,
  facts?: ProjectFacts,
): string[] {
  return rules
    .filter((r): r is ClockRule => r.kind === 'clock' && cancelsOn(r, event, facts))
    .map((r) => r.key)
}

export function keysSatisfiedByEvent(rules: readonly PackRule[], event: string): string[] {
  return rules
    .filter((r): r is ClockRule => r.kind === 'clock' && r.satisfiedBy !== undefined)
    .filter(({ satisfiedBy: by }) => (Array.isArray(by) ? by : (by?.allOf ?? [])).includes(event))
    .map((r) => r.key)
}

export function keysOnlyIfHearingScheduled(rules: readonly PackRule[]): string[] {
  return rules
    .filter((r) => r.kind === 'clock' && r.onlyIfHearingScheduled === true)
    .map((r) => r.key)
}
