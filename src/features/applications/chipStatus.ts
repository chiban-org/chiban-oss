import type { Status } from '@/features/design/tokens'
import type { ApplicationStatus } from '@/features/lifecycle/caseStatus'

export function applicationChipStatus(status: ApplicationStatus): Status {
  if (status.category === 'closed_denied') return 'failed'
  return status.category === 'active' ? 'passed' : 'neutral'
}
