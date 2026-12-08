import type { ClockRow } from '@/features/clocks/adjustClock'
import { requireDue } from '@/features/clocks/clockDue'
import type { OperationOfLawSpec } from '@/features/packs/schema/lifecycle'
import { addDays, type CivilDate } from '@/types/civilDate'

type DatedClock = Pick<ClockRow, 'startDate' | 'computedDue' | 'currentDue' | 'rolledFrom'>

export function effectiveDateOf(
  source: OperationOfLawSpec['effectiveOn'],
  clock: DatedClock,
  requestedOn: CivilDate | null,
): CivilDate | null {
  if (source === 'original_due') {
    return (clock.rolledFrom as CivilDate | null) ?? requireDue({ currentDue: clock.computedDue })
  }
  if (source === 'adjusted_due') return requireDue(clock)
  if (source === 'fired_on') return addDays(requireDue(clock), 1)
  if (source === 'clock_start') return clock.startDate as CivilDate
  return requestedOn
}
