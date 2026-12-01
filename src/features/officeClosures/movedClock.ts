import type { ClockRow } from '@/features/clocks/adjustClock'
import { computeDue, rollToOpenDay } from '@/features/clocks/computeDue'
import { closedDayMove } from '@/features/clocks/countingRules'
import { describeCounting } from '@/features/clocks/describeCounting'
import { dueInputFor } from '@/features/clocks/ruleEngine'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import type { ClockRule } from '@/features/packs/schema'
import { addDays, type CivilDate, compareCivil, daysBetween } from '@/types/civilDate'

export interface ClockMove {
  computedDue: CivilDate
  currentDue: CivilDate
  rolledFrom: CivilDate | null
  countingMethod: string
  status: 'running' | 'overdue'
}

export function movedClock(
  clock: ClockRow,
  rule: ClockRule,
  calendar: TownCalendar,
  today: CivilDate,
): ClockMove | null {
  if (rule.direction !== 'after') return null
  if (clock.status !== 'running' && clock.status !== 'overdue') return null
  const length = { unit: clock.lengthUnit, value: clock.lengthValue }
  const input = dueInputFor(rule, length, clock.startDate as CivilDate, calendar)
  const recomputed = computeDue(input)
  const storedComputed = clock.computedDue as CivilDate
  const baseMoved = compareCivil(recomputed.due, storedComputed) > 0
  const stored = clock.currentDue as CivilDate
  const shifted = baseMoved ? addDays(stored, daysBetween(storedComputed, recomputed.due)) : stored
  const rolls = closedDayMove(calendar.policy, rule) === 'next'
  const currentDue = rolls ? rollToOpenDay(shifted, 1, input.holidays) : shifted
  if (!baseMoved && compareCivil(currentDue, stored) === 0) return null
  return {
    computedDue: baseMoved ? recomputed.due : storedComputed,
    currentDue,
    rolledFrom: baseMoved ? recomputed.rolledFrom : (clock.rolledFrom as CivilDate | null),
    countingMethod: baseMoved ? describeCounting(input, recomputed) : clock.countingMethod,
    status:
      clock.status === 'overdue' && compareCivil(currentDue, today) < 0 ? 'overdue' : 'running',
  }
}
