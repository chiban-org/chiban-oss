import type { Role } from '@/constants/roles'
import type { CaseWorkPlan } from './workPlanTypes'

export interface CaseViewInput {
  roles: readonly Role[]
  manages: boolean
  recordsService: boolean
  refersCounsel: boolean
  assigned: boolean
}

export type CaseView = 'office' | 'field' | 'counsel'

export function caseViewFor(input: CaseViewInput): CaseView {
  if (input.refersCounsel && !input.manages && !input.recordsService) return 'counsel'
  const fieldOnly = input.roles.includes('inspector') && !input.roles.includes('staff')
  return fieldOnly && input.recordsService && !input.assigned ? 'field' : 'office'
}

export function counselReferralApplies(plan: Pick<CaseWorkPlan, 'category' | 'stayed'>): boolean {
  return plan.category === 'active' && !plan.stayed
}
