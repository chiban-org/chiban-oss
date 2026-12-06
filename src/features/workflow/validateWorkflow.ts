import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import { CORE_STATES, type CoreState, TERMINAL_STATES } from '@/features/applications/states'
import type { ProceedingClassification } from '@/features/packs/schema'
import type { Lifecycle } from '@/features/packs/schema/lifecycle'
import { effectiveGraphIssues } from '@/features/workflow/effectiveGraph'
import { directIssueSwitchOf, switchKeysOf } from '@/features/workflow/lifecycleSwitches'

export interface WorkflowIssue {
  code:
    | 'unknown_state'
    | 'terminal_state_substep'
    | 'duplicate_substep'
    | 'missing_required_substep'
    | 'direct_issue_not_allowed'
    | 'unknown_switch'
    | 'optional_state_without_bypass'
    | 'state_not_optional'
    | 'unreachable_state'
    | 'no_way_out'
    | 'unknown_local_name'
  state?: string
  key?: string
}

type Workflow = ApplicationTypeBody['workflow']

function inLifecycle(state: string, lifecycle: Lifecycle | null): boolean {
  return lifecycle?.states.some((s) => s.key === state) ?? false
}

function stateKnown(state: string, lifecycle: Lifecycle | null): boolean {
  return (CORE_STATES as readonly string[]).includes(state) || inLifecycle(state, lifecycle)
}

function stateFinal(state: string, lifecycle: Lifecycle | null): boolean {
  if (lifecycle?.states.some((s) => s.key === state && s.terminal === true)) return true
  return !inLifecycle(state, lifecycle) && TERMINAL_STATES.includes(state as CoreState)
}

function issuesDirectly(
  workflow: Workflow,
  lifecycle: Lifecycle | null,
  switchDefaults: Readonly<Record<string, boolean>>,
): boolean {
  if (workflow.allowsDirectIssue) return true
  const key = lifecycle === null ? null : directIssueSwitchOf(lifecycle)
  return key !== null && (workflow.switches?.[key] ?? switchDefaults[key]) === true
}

function lifecycleIssues(
  workflow: Workflow,
  lifecycle: Lifecycle,
  switchDefaults: Readonly<Record<string, boolean>>,
): WorkflowIssue[] {
  const declared = new Set(switchKeysOf(lifecycle))
  return [
    ...Object.keys(workflow.switches ?? {})
      .filter((key) => !declared.has(key))
      .map((key): WorkflowIssue => ({ code: 'unknown_switch', key })),
    ...Object.keys(workflow.localNames ?? {})
      .filter((state) => !inLifecycle(state, lifecycle))
      .map((state): WorkflowIssue => ({ code: 'unknown_local_name', state })),
    ...effectiveGraphIssues(lifecycle, workflow, switchDefaults),
  ]
}

export function validateWorkflow(
  workflow: Workflow,
  classification: Pick<ProceedingClassification, 'requiredSubsteps' | 'directIssueAllowed'>,
  lifecycle: Lifecycle | null = null,
  switchDefaults: Readonly<Record<string, boolean>> = {},
): WorkflowIssue[] {
  const issues: WorkflowIssue[] = []
  const seen = new Set<string>()
  for (const { state, key } of workflow.substeps) {
    if (!stateKnown(state, lifecycle)) {
      issues.push({ code: 'unknown_state', state, key })
      continue
    }
    if (stateFinal(state, lifecycle)) issues.push({ code: 'terminal_state_substep', state, key })
    const id = `${state}:${key}`
    if (seen.has(id)) issues.push({ code: 'duplicate_substep', state, key })
    seen.add(id)
  }
  for (const { state, key } of classification.requiredSubsteps) {
    if (!seen.has(`${state}:${key}`)) issues.push({ code: 'missing_required_substep', state, key })
  }
  if (issuesDirectly(workflow, lifecycle, switchDefaults) && !classification.directIssueAllowed) {
    issues.push({ code: 'direct_issue_not_allowed' })
  }
  return lifecycle === null
    ? issues
    : [...issues, ...lifecycleIssues(workflow, lifecycle, switchDefaults)]
}
