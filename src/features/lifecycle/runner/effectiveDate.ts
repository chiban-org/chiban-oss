import type { ClockRow } from '@/features/clocks/adjustClock'
import type { OperationOfLawSpec } from '@/features/packs/schema/lifecycle'
import { addDays, type CivilDate } from '@/types/civilDate'

type DatedClock = Pick<ClockRow, 'startDate' | 'computedDue' | 'currentDue' | 'rolledFrom'>

export function effectiveDateOf(
  source: OperationOfLawSpec['effectiveOn'],
  clock: DatedClock,
  requestedOn: CivilDate | null,
): CivilDate | null {
  if (source === 'original_due') return (clock.rolledFrom ?? clock.computedDue) as CivilDate
  if (source === 'adjusted_due') return clock.currentDue as CivilDate
  if (source === 'fired_on') return addDays(clock.currentDue as CivilDate, 1)
  if (source === 'clock_start') return clock.startDate as CivilDate
  return requestedOn
}
