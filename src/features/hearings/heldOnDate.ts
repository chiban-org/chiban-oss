import type { ProceedingClassification } from '@/features/packs/schema'
import { type CivilDate, compareCivil } from '@/types/civilDate'

export type HeldOnDateError = 'before_meeting' | 'after_meeting'

export function heldOnDateError(
  classification: ProceedingClassification | undefined,
  heldOn: CivilDate,
  meetingDate: CivilDate,
): HeldOnDateError | null {
  const order = compareCivil(heldOn, meetingDate)
  if (order < 0) return 'before_meeting'
  if (order > 0 && classification?.hearingHeldOnNoticedDate === true) return 'after_meeting'
  return null
}
