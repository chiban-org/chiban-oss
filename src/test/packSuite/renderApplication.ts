import type { CompletenessCopy } from '@/features/applications/completenessStep'
import type { StaffApplicationView } from '@/features/applications/staffApplicationView'
import { determinationVisibility } from '@/features/boards/determinationVisibility'
import type { BoardPanelData } from '@/features/boards/panelData'
import { NO_FIXED_DATE } from '@/features/clocks/clockDue'
import type { PortalApplicationView } from '@/features/portal/portalView'

export function clockRows(clocks: StaffApplicationView['clocks']): string[][] {
  return clocks.map((clock) => [
    clock.ruleLabel,
    clock.citation.label,
    clock.startEvent,
    clock.startDate,
    clock.computedDue ?? NO_FIXED_DATE,
    clock.currentDue?.value ?? NO_FIXED_DATE,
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

type PanelShown = Pick<
  BoardPanelData,
  'boardName' | 'acceptanceText' | 'regional' | 'determinations' | 'certification' | 'exerciseText'
>

export function panelRows(panel: PanelShown): string[][] {
  const shown = determinationVisibility(panel)
  return [
    ['Board', panel.boardName],
    ['Acceptance', panel.acceptanceText ?? 'none'],
    ...(shown?.regional === true ? [['Regional impact', panel.regional.summary]] : []),
    ...(shown?.waterBodies === true
      ? panel.determinations.map((view) => ['Determination', view.recordedText ?? 'none'])
      : []),
    ['Certification offered', panel.certification.offered ? 'yes' : 'no'],
    ...panel.certification.history.map((entry) => ['Certification history', entry]),
    ['Exercise', panel.exerciseText ?? 'none'],
  ]
}
