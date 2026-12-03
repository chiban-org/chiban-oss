import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DueInput } from '@/features/clocks/computeDue'
import { computeDue, type DueResult } from '@/features/clocks/computeDue'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import { evaluateCondition } from '@/features/forms/condition'
import type { ProjectFacts } from '@/features/forms/validateSubmission'
import { defaultOptionValues } from '@/features/localOptions/evaluate'
import { loadPack } from '@/features/packs/loadPack'
import type {
  ClockLength,
  ClockRule,
  FactCondition,
  LocalOptionValue,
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

type LocalOptionFact = Extract<FactCondition, { fact: 'localOption' }>
type CaseCondition = Extract<ClockLength, { cases: unknown }>['cases'][number]['when']

export function onlyWhenConditions(onlyWhen: OnlyWhen | undefined): readonly FactCondition[] {
  if (onlyWhen === undefined) return []
  return Array.isArray(onlyWhen) ? onlyWhen : [onlyWhen]
}

function onlyWhenMatches(onlyWhen: OnlyWhen, facts: ProjectFacts): boolean {
  return onlyWhenConditions(onlyWhen).every((c) => factMatches(c, facts))
}

function optionValueOf(option: string, facts: ProjectFacts): LocalOptionValue {
  if (facts.localOptions !== undefined && Object.hasOwn(facts.localOptions, option)) {
    return facts.localOptions[option] ?? null
  }
  return defaultOptionValues(loadPack().localOptions)[option] ?? null
}

function localOptionMatches(when: LocalOptionFact, facts: ProjectFacts): boolean {
  const value = optionValueOf(when.option, facts)
  if (when.is !== undefined) return value === when.is
  return typeof value === 'string' && (when.in ?? []).includes(value)
}

export function factMatches(when: CaseCondition, facts: ProjectFacts): boolean {
  if (when.fact === 'classification') {
    return facts.classification !== null && when.in.includes(facts.classification)
  }
  if (when.fact === 'determination') return (facts.determinations?.[when.key] ?? false) === when.is
  if (when.fact === 'decisionFiledLate') return facts.decisionFiledLate === when.is
  if (when.fact === 'outcome') return facts.outcome !== undefined && when.in.includes(facts.outcome)
  if (when.fact === 'significantDecision') return (facts.significantDecision ?? false) === when.is
  if (when.fact === 'finalReviewBoard') {
    return facts.finalReviewBoard !== undefined && when.in.includes(facts.finalReviewBoard)
  }
  if (when.fact === 'localOption') return localOptionMatches(when, facts)
  if (when.fact === 'restrictionImposed') return (facts.restrictionImposed ?? false) === when.is
  return evaluateCondition(
    { field: 'dwellingUnits', op: 'gt', value: when.gt },
    { dwellingUnits: facts.dwellingUnits ?? 0 },
  )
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
    const hit = length.cases.find((c) => factMatches(c.when, facts))
    const value = hit?.value ?? length.otherwise
    return { unit: length.unit, value, source: 'pack_rule', packDefault: value }
  }
  if (length.unit === 'stated_date') {
    throw new AppError(ErrorIds.PACK_INVALID, 'A stated date rule has no fixed length', {
      key: rule.key,
    })
  }
  if (townValue !== undefined && hasLocalBound(rule)) {
    return {
      unit: length.unit,
      value: townValue,
      source: 'town_setting',
      packDefault: length.value,
    }
  }
  return { unit: length.unit, value: length.value, source: 'pack_rule', packDefault: length.value }
}

export function hasLocalBound(rule: ClockRule): boolean {
  return rule.overridePolicy.policy === 'minimum' || rule.overridePolicy.policy === 'maximum'
}

export function dueInputFor(
  rule: ClockRule,
  length: { unit: 'days' | 'months' | 'business_days'; value: number },
  start: CivilDate,
  calendar: TownCalendar,
): DueInput {
  return {
    start,
    length,
    direction: rule.direction,
    clockType: rule.clockType,
    holidays: calendar.asOf(start),
    policy: calendar.policy,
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

export function keysSatisfiedByDecision(rules: readonly PackRule[]): string[] {
  return rules.filter((r) => r.kind === 'clock' && r.satisfiedByDecision === true).map((r) => r.key)
}

export function keysSatisfiedByInspection(rules: readonly PackRule[]): string[] {
  return rules
    .filter((r) => r.kind === 'clock' && r.satisfiedByInspection === true)
    .map((r) => r.key)
}

export function keysSatisfiedByCompletion(rules: readonly PackRule[]): string[] {
  return rules
    .filter((r) => r.kind === 'clock' && r.satisfiedByCompletion === true)
    .map((r) => r.key)
}

export function keysSatisfiedByRecommendation(rules: readonly PackRule[]): string[] {
  return rules
    .filter((r) => r.kind === 'clock' && r.satisfiedByRecommendation === true)
    .map((r) => r.key)
}

export function keysOnlyIfHearingScheduled(rules: readonly PackRule[]): string[] {
  return rules
    .filter((r) => r.kind === 'clock' && r.onlyIfHearingScheduled === true)
    .map((r) => r.key)
}
