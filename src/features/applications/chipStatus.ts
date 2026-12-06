import type { Status } from '@/features/design/tokens'
import type { ApplicationStatus } from '@/features/lifecycle/caseStatus'

const CORE_CHIP: Partial<Record<string, Status>> = {
  issued: 'passed',
  suspended: 'overdue',
  denied: 'failed',
  expired: 'failed',
}

export function applicationChipStatus(status: ApplicationStatus): Status {
  if (status.core !== null) return CORE_CHIP[status.core] ?? 'neutral'
  if (status.category === 'closed_denied') return 'failed'
  return status.category === 'active' ? 'passed' : 'neutral'
}
