import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import { CORE_STATES, type CoreState, TERMINAL_STATES } from '@/features/applications/states'
import type { ProceedingClassification } from '@/features/packs/schema'

export interface WorkflowIssue {
  code:
    | 'unknown_state'
    | 'terminal_state_substep'
    | 'duplicate_substep'
    | 'missing_required_substep'
    | 'direct_issue_not_allowed'
  state?: string
  key?: string
}

export function validateWorkflow(
  workflow: ApplicationTypeBody['workflow'],
  classification: Pick<ProceedingClassification, 'requiredSubsteps' | 'directIssueAllowed'>,
  lifecycleStates: readonly string[] = [],
): WorkflowIssue[] {
  const issues: WorkflowIssue[] = []
  const seen = new Set<string>()
  for (const { state, key } of workflow.substeps) {
    const core = (CORE_STATES as readonly string[]).includes(state)
    if (!core && !lifecycleStates.includes(state)) {
      issues.push({ code: 'unknown_state', state, key })
      continue
    }
    if (core && TERMINAL_STATES.includes(state as CoreState))
      issues.push({ code: 'terminal_state_substep', state, key })
    const id = `${state}:${key}`
    if (seen.has(id)) issues.push({ code: 'duplicate_substep', state, key })
    seen.add(id)
  }
  for (const { state, key } of classification.requiredSubsteps) {
    if (!seen.has(`${state}:${key}`)) issues.push({ code: 'missing_required_substep', state, key })
  }
  if (workflow.allowsDirectIssue && !classification.directIssueAllowed) {
    issues.push({ code: 'direct_issue_not_allowed' })
  }
  return issues
}
