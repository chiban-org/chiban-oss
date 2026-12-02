import type { DueInput, DueResult } from '@/features/clocks/computeDue'
import { closedDayMove } from '@/features/clocks/countingRules'
import type { HolidayCalendar } from '@/features/clocks/holidayCalendar'
import type { CountingPolicy } from '@/features/packs/schema'
import { addDays, type CivilDate, dayOfWeek } from '@/types/civilDate'

function countsClosures(policy: CountingPolicy): boolean {
  return policy.officeClosures?.intermediate === 'count'
}

function isWeekend(d: CivilDate): boolean {
  const dow = dayOfWeek(d)
  return dow === 0 || dow === 6
}

export function isSkippedDay(
  d: CivilDate,
  holidays: HolidayCalendar,
  policy: CountingPolicy,
): boolean {
  if (isWeekend(d)) return true
  if (!holidays.isHoliday(d)) return false
  return !(countsClosures(policy) && holidays.closureOnly(d))
}

export function landingRoll(due: CivilDate, input: DueInput): DueResult {
  const { holidays, policy } = input
  if (!countsClosures(policy) || !holidays.closureOnly(due)) return { due, rolledFrom: null }
  const move = closedDayMove(policy, input)
  if (move === 'stay') return { due, rolledFrom: null }
  const step = move === 'next' ? 1 : -1
  let day = due
  while (isWeekend(day) || holidays.isHoliday(day)) day = addDays(day, step)
  return { due: day, rolledFrom: due }
}
