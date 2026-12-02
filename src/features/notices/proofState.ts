import type { ItemState } from '@/features/notices/noticeStatus'
import { type CivilDate, compareCivil } from '@/types/civilDate'

export function proofState(
  effectiveOn: CivilDate | null,
  dueOn: CivilDate,
  earliestOn: CivilDate | null,
): ItemState {
  if (effectiveOn === null) return 'missing'
  if (earliestOn !== null && compareCivil(effectiveOn, earliestOn) < 0) return 'proved_too_early'
  return compareCivil(effectiveOn, dueOn) <= 0 ? 'proved_on_time' : 'proved_late'
}
