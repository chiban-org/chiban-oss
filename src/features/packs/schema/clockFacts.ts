import type { ClockRule, FactCondition, OnlyWhen } from './rules'

function listed(onlyWhen: OnlyWhen | undefined): readonly FactCondition[] {
  if (onlyWhen === undefined) return []
  return Array.isArray(onlyWhen) ? onlyWhen : [onlyWhen]
}

export function clockFactConditions(rule: ClockRule): readonly FactCondition[] {
  const cancelled =
    rule.cancelledBy !== undefined && typeof rule.cancelledBy === 'object'
      ? listed(rule.cancelledBy.onlyWhen)
      : []
  const cases = 'cases' in rule.length ? rule.length.cases.map((c) => c.when) : []
  return [...listed(rule.onlyWhen), ...cancelled, ...cases]
}
