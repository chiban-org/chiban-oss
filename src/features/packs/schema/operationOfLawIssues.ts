import type { Lifecycle } from './lifecycle'
import type { PackRule } from './manifest'
import { satisfierEvents } from './rules'

function namedByLifecycles(lifecycles: readonly Lifecycle[]): Set<string> {
  return new Set(
    lifecycles.flatMap((l) =>
      l.transitions.flatMap((t) => [
        ...(t.operationOfLaw === undefined ? [] : [t.operationOfLaw.clock]),
        ...(t.action.type === 'review_request' && typeof t.action.clock === 'string'
          ? [t.action.clock]
          : []),
      ]),
    ),
  )
}

export function operationOfLawIssues(
  rules: PackRule[],
  lifecycles: readonly Lifecycle[] = [],
): string[] {
  const named = namedByLifecycles(lifecycles)
  return rules.flatMap((r) => {
    if (r.kind !== 'clock' || r.consequence.kind !== 'by_operation_of_law') return []
    if (named.has(r.key)) {
      return [`clock ${r.key}: by_operation_of_law is refused on a clock a lifecycle names`]
    }
    const { trigger, result, showsOutcomeAndAppeal } = r.consequence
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
    if (
      trigger === 'on_request' &&
      satisfierEvents(r.satisfiedBy).includes('decision_notice_sent')
    ) {
      issues.push(`${prefix} and satisfiedBy decision_notice_sent is not supported yet`)
    }
    return issues
  })
}
