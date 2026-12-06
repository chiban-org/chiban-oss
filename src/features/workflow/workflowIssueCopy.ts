import type { Lifecycle } from '@/features/packs/schema/lifecycle'
import type { WorkflowIssue } from '@/features/workflow/validateWorkflow'
import { words } from '@/lib/words'

type Writer = (name: string, issue: WorkflowIssue) => string

const stateWords = (issue: WorkflowIssue) => words(issue.state ?? 'state')
const stepWords = (issue: WorkflowIssue) => words(issue.key ?? 'step')

const WRITERS: Record<WorkflowIssue['code'], Writer> = {
  unknown_state: (_name, issue) =>
    `${stateWords(issue)} is not a state of this kind of proceeding. Remove its steps before publishing.`,
  unknown_local_name: (_name, issue) =>
    `${stateWords(issue)} is not a state of this kind of proceeding. Remove the name you gave it before publishing.`,
  unknown_switch: (_name, issue) => `${stepWords(issue)} is not a switch this proceeding uses.`,
  optional_state_without_bypass: (name) =>
    `${name} cannot be switched off: the state pack declares no way around it.`,
  state_not_optional: (name) => `${name} cannot be switched off: the state pack requires it.`,
  unreachable_state: (name) => `No case could reach ${name} with these settings.`,
  no_way_out: (name) => `A case in ${name} could never finish with these settings.`,
  terminal_state_substep: (name, issue) =>
    `${name} is a final state, so it cannot have the ${stepWords(issue)} step.`,
  duplicate_substep: (name, issue) => `${name} lists the ${stepWords(issue)} step more than once.`,
  missing_required_substep: (name, issue) =>
    `${name} needs a ${stepWords(issue)} step for this kind of proceeding.`,
  direct_issue_not_allowed: () =>
    'This kind of proceeding cannot be issued directly. It has to go through the board.',
}

export function writeIssue(issue: WorkflowIssue, stateName: string): string {
  return WRITERS[issue.code](stateName, issue)
}

export function lifecycleIssueText(issue: WorkflowIssue, lifecycle: Lifecycle): string {
  const label = lifecycle.states.find((s) => s.key === issue.state)?.label
  return writeIssue(issue, label ?? words(issue.state ?? 'state'))
}
