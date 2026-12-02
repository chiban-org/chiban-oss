import type { PackRule } from './manifest'
import type { ClockRule } from './rules'

const RECOMMENDATION_SATISFIERS: readonly string[] = ['decision', 'legislative_review_request']

function recommendationFinalIssues(r: ClockRule): string[] {
  const issues: string[] = []
  if (r.consequence.kind === 'by_operation_of_law' && !r.consequence.showsOutcomeAndAppeal) {
    issues.push(`clock ${r.key}: recommendation_final must show its outcome and appeal`)
  }
  const plainDays =
    r.length.unit === 'days' &&
    !('cases' in r.length) &&
    !('earlierOfNextRegularMeeting' in r.length)
  if (!plainDays) issues.push(`clock ${r.key}: recommendation_final needs a plain days length`)
  return issues
}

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
      (trigger === 'on_request' && result === 'approved') ||
      (trigger === 'automatic' &&
        result === 'recommendation_final' &&
        RECOMMENDATION_SATISFIERS.includes(satisfiedBy))
    if (!built) issues.push(`${prefix} and result ${result} is not supported yet`)
    if (satisfiedBy === 'legislative_review_request' && result !== 'recommendation_final') {
      issues.push(
        `clock ${r.key}: satisfiedBy legislative_review_request needs result recommendation_final`,
      )
    }
    if (result === 'recommendation_final') issues.push(...recommendationFinalIssues(r))
    if (trigger === 'on_request' && showsOutcomeAndAppeal) {
      issues.push(`${prefix} and showsOutcomeAndAppeal is not supported yet`)
    }
    if (trigger === 'on_request' && satisfiedBy === 'decision_notice') {
      issues.push(`${prefix} and satisfiedBy decision_notice is not supported yet`)
    }
    return issues
  })
}
