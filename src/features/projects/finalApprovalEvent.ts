import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'

export const PROJECT_FINAL_APPROVAL = 'project_final_approval'

export function emitsFinalApproval(transition: LifecycleTransition): boolean {
  const outcomeEmits = Object.values(transition.outcomeEmits ?? {}).flat()
  return [...(transition.emits ?? []), ...outcomeEmits].includes(PROJECT_FINAL_APPROVAL)
}

const APPROVING: readonly string[] = ['approved', 'approved_with_conditions']

export function isApprovingOutcome(outcome: string | null): boolean {
  return outcome !== null && APPROVING.includes(outcome)
}
