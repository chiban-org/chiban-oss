import type { EnforcementStatus } from '@/db/schema'
import type { Status } from '@/features/design/tokens'
import type { OpenGroup } from './openGroups'

const OPEN_CASE: readonly EnforcementStatus[] = [
  'intake',
  'investigating',
  'violation_found',
  'order_issued',
  'in_court',
]

export function caseOpenGroup(status: EnforcementStatus): OpenGroup | null {
  return OPEN_CASE.includes(status) ? 'case' : null
}

const FAILED_CASE: readonly EnforcementStatus[] = ['violation_found', 'order_issued', 'in_court']

export function caseChip(status: EnforcementStatus): Status {
  return FAILED_CASE.includes(status) ? 'failed' : 'neutral'
}
