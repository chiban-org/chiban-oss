import { StatusChip } from '@/components/StatusChip'
import { applicationChipStatus } from '@/features/applications/chipStatus'
import type { ApplicationStatus } from '@/features/lifecycle/caseStatus'

export function ApplicationStatusChip({
  status,
  label,
}: {
  status: ApplicationStatus
  label: string
}) {
  return <StatusChip status={applicationChipStatus(status)} label={label} />
}
