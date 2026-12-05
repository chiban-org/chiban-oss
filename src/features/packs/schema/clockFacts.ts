import { flattenConditions } from './factConditions'
import type { ClockRule, FactCondition } from './rules'

export function clockFactConditions(rule: ClockRule): readonly FactCondition[] {
  const cancelled =
    rule.cancelledBy !== undefined && typeof rule.cancelledBy === 'object'
      ? flattenConditions(rule.cancelledBy.onlyWhen)
      : []
  const cases =
    'cases' in rule.length ? rule.length.cases.flatMap((c) => flattenConditions(c.when)) : []
  return [...flattenConditions(rule.onlyWhen), ...cancelled, ...cases]
}
