import type { ApplicationStatus } from '@/features/lifecycle/caseStatus'
import { lowerFirst, words } from '@/lib/words'

export const APPROVED = 'Approved'

export function substepLabel(substep: string, declared: { key: string; label: string }[]): string {
  return declared.find((s) => s.key === substep)?.label ?? words(substep)
}

export function applicationStatusText(
  status: ApplicationStatus,
  substep: string | null,
  declared: { key: string; label: string }[],
  board = true,
): string {
  const base = !board && status.category === 'decided' ? APPROVED : status.label
  return substep === null ? base : `${base}, ${lowerFirst(substepLabel(substep, declared))}`
}
