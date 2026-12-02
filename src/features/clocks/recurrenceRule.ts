import { computeRuleDue } from '@/features/clocks/ruleEngine'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import type { ClockRule, PackRule } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

export type RecurringClockRule = ClockRule & { recurrence: NonNullable<ClockRule['recurrence']> }

export const REVIEW_RECORDED = 'review_recorded'

export function isRecurring(rule: PackRule | undefined): rule is RecurringClockRule {
  return rule?.kind === 'clock' && rule.recurrence !== undefined
}

export function nextPeriodRule(rule: RecurringClockRule): ClockRule {
  return { ...rule, length: rule.recurrence.every }
}

export function nextPeriodDue(
  rule: RecurringClockRule,
  from: CivilDate,
  calendar: TownCalendar,
): CivilDate {
  return computeRuleDue(nextPeriodRule(rule), rule.recurrence.every, from, calendar).due
}

export function timedRule(rule: ClockRule, startedBy: string): ClockRule {
  return startedBy === REVIEW_RECORDED && isRecurring(rule) ? nextPeriodRule(rule) : rule
}
