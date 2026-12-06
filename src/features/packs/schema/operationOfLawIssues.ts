import type { PackRule } from './manifest'

export function operationOfLawIssues(rules: PackRule[]): string[] {
  return rules.flatMap((r) => {
    if (r.kind !== 'clock' || r.consequence.kind !== 'by_operation_of_law') return []
    const { trigger, result, satisfiedBy, showsOutcomeAndAppeal } = r.consequence
    const prefix = `clock ${r.key}: by_operation_of_law with trigger ${trigger}`
    const issues: string[] = []
    if (r.clockType !== 'action_due') {
      issues.push(`clock ${r.key} is by_operation_of_law and must be an action_due clock`)
    }
    const built =
      (trigger === 'automatic' && result === 'refused') ||
      (trigger === 'on_request' && result === 'approved')
    if (!built) issues.push(`${prefix} and result ${result} is not supported yet`)
    if (trigger === 'on_request' && showsOutcomeAndAppeal) {
      issues.push(`${prefix} and showsOutcomeAndAppeal is not supported yet`)
    }
    if (trigger === 'on_request' && satisfiedBy === 'decision_notice') {
      issues.push(`${prefix} and satisfiedBy decision_notice is not supported yet`)
    }
    return issues
  })
}
