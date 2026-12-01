import type { CompletenessCopy } from '@/features/applications/completenessStep'
import type { StaffApplicationView } from '@/features/applications/staffApplicationView'
import type { PortalApplicationView } from '@/features/portal/portalView'

export function clockRows(clocks: StaffApplicationView['clocks']): string[][] {
  return clocks.map((clock) => [
    clock.ruleLabel,
    clock.citation.label,
    clock.startEvent,
    clock.startDate,
    clock.computedDue,
    clock.currentDue.value,
    clock.rolledFrom ?? 'none',
    clock.countingMethod,
    clock.consequence,
    clock.extensionPolicy,
    clock.status,
  ])
}

export function stateRows(
  staff: StaffApplicationView,
  portal: PortalApplicationView | null,
): string[][] {
  const substep = staff.substeps.find((candidate) => candidate.key === staff.substep)
  return [
    ['Application type', staff.typeLabel],
    ['Staff step', substep?.label ?? 'none'],
    ['Received', staff.receivedDate ?? 'none'],
    ['Completed', staff.completedDate ?? 'none'],
    ['Applicant sees', portal?.stateLabel ?? 'none'],
  ]
}

export function completenessRows(copy: CompletenessCopy, marked: string | null): string[][] {
  if (marked !== null) return [['Marked', marked]]
  return [
    ['Pending', copy.pending],
    ['Detail', copy.detail],
  ]
}
