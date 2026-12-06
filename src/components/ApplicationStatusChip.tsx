import { StatusChip } from '@/components/StatusChip'
import { applicationChipStatus } from '@/features/applications/chipStatus'
import type { CoreState } from '@/features/applications/states'
import { coreStatusOf } from '@/features/lifecycle/caseStatus'

export function ApplicationStatusChip({ state, label }: { state: CoreState; label: string }) {
  return <StatusChip status={applicationChipStatus(coreStatusOf(state))} label={label} />
}
