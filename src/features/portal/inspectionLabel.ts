import type { Status } from '@/features/design/tokens'
import {
  inspectionStateLabel,
  type LabelColumns,
  type StandingColumns,
  standingChip,
  standingOf,
} from '@/features/inspections/standing'

export function portalInspectionLabel(
  row: StandingColumns & LabelColumns & { scheduledDate: string | null },
  today: string,
): { chip: Status; label: string } {
  const standing = standingOf(row)
  const pending = standing === 'booked' && row.scheduledDate !== null && row.scheduledDate < today
  return {
    chip: standingChip(standing),
    label: pending ? 'Result pending' : inspectionStateLabel(row),
  }
}
