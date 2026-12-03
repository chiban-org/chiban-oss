import type { ClockRow } from '@/features/clocks/adjustClock'
import { computeDue, isNonBusinessDay, rollToOpenDay } from '@/features/clocks/computeDue'
import { landingHolidays } from '@/features/clocks/closureCounting'
import { closedDayMove } from '@/features/clocks/countingRules'
import { describeCounting } from '@/features/clocks/describeCounting'
import { dueInputFor } from '@/features/clocks/ruleEngine'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import type { ClockRule } from '@/features/packs/schema'
import { type CivilDate, compareCivil } from '@/types/civilDate'

export interface ClockMove {
  computedDue: CivilDate
  currentDue: CivilDate
  rolledFrom: CivilDate | null
  countingMethod: string
  status: 'running' | 'overdue'
}

export interface ClosureCalendars {
  before: TownCalendar
  after: TownCalendar
}

export function movedClock(
  clock: ClockRow,
  rule: ClockRule,
  calendars: ClosureCalendars,
  today: CivilDate,
): ClockMove | null {
  const calendar = calendars.after
  if (rule.direction !== 'after') return null
  if (clock.status !== 'running' && clock.status !== 'overdue') return null
  const length = { unit: clock.lengthUnit, value: clock.lengthValue }
  const input = dueInputFor(rule, length, clock.startDate as CivilDate, calendar)
  const recomputed = computeDue(input)
  const storedComputed = clock.computedDue as CivilDate
  const baseMoved = compareCivil(recomputed.due, storedComputed) > 0
  const stored = clock.currentDue as CivilDate
  const landing = landingHolidays(input)
  const landingBefore = landingHolidays({ ...input, holidays: calendars.before.asOf(input.start) })
  const closedByChange =
    isNonBusinessDay(stored, landing) && !isNonBusinessDay(stored, landingBefore)
  const rolls = closedDayMove(calendar.policy, rule) === 'next' && closedByChange
  const kept = rolls ? rollToOpenDay(stored, 1, landing) : stored
  const currentDue = baseMoved && compareCivil(recomputed.due, kept) > 0 ? recomputed.due : kept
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
