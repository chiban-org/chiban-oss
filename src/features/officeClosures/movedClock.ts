import type { ClockRow } from '@/features/clocks/adjustClock'
import { computeDue } from '@/features/clocks/computeDue'
import { closedDayMove } from '@/features/clocks/countingRules'
import { describeCounting } from '@/features/clocks/describeCounting'
import type { HolidayCalendar } from '@/features/clocks/holidayCalendar'
import { dueInputFor } from '@/features/clocks/ruleEngine'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import type { ClockRule } from '@/features/packs/schema'
import { addDays, type CivilDate, compareCivil, dayOfWeek, daysBetween } from '@/types/civilDate'

export interface ClockMove {
  computedDue: CivilDate
  currentDue: CivilDate
  rolledFrom: CivilDate | null
  countingMethod: string
  status: 'running' | 'overdue'
}

function isClosed(day: CivilDate, holidays: HolidayCalendar): boolean {
  const weekday = dayOfWeek(day)
  return weekday === 0 || weekday === 6 || holidays.isHoliday(day)
}

function nextOpenDay(day: CivilDate, holidays: HolidayCalendar): CivilDate {
  let open = day
  while (isClosed(open, holidays)) open = addDays(open, 1)
  return open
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
  if (compareCivil(recomputed.due, storedComputed) <= 0) return null
  const shifted = addDays(
    clock.currentDue as CivilDate,
    daysBetween(storedComputed, recomputed.due),
  )
  const rolls = closedDayMove(calendar.policy, rule) === 'next'
  const currentDue = rolls ? nextOpenDay(shifted, calendar.current) : shifted
  return {
    computedDue: recomputed.due,
    currentDue,
    rolledFrom: recomputed.rolledFrom,
    countingMethod: describeCounting(input, recomputed),
    status:
      clock.status === 'overdue' && compareCivil(currentDue, today) < 0 ? 'overdue' : 'running',
  }
}
