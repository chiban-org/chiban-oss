import type { StaffApplicationView } from '@/features/applications/staffApplicationView'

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
