import { STATE_LABELS } from '@/features/applications/states'
import type { Lifecycle } from '@/features/packs/schema/lifecycle'
import type { WorkflowIssue } from '@/features/workflow/validateWorkflow'
import { lifecycleIssueText, writeIssue } from '@/features/workflow/workflowIssueCopy'
import { words } from '@/lib/words'

function stateName(issue: WorkflowIssue): string {
  return issue.state === undefined
    ? 'That state'
    : ((STATE_LABELS as Record<string, string>)[issue.state] ?? words(issue.state))
}

export function workflowIssueText(
  issue: WorkflowIssue,
  lifecycle: Lifecycle | null = null,
): string {
  if (lifecycle !== null) return lifecycleIssueText(issue, lifecycle)
  if (issue.code === 'unknown_state') return 'A step is placed under a state that does not exist.'
  return writeIssue(issue, stateName(issue))
}
