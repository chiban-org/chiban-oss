import type { DueInput, DueResult } from '@/features/clocks/computeDue'
import { closedDayMove, recommendsEarlier } from '@/features/clocks/countingRules'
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

function openDayFrom(from: CivilDate, step: 1 | -1, holidays: HolidayCalendar): CivilDate {
  let day = from
  while (isWeekend(day) || holidays.isHoliday(day)) day = addDays(day, step)
  return day
}

export function landingHolidays(input: DueInput): HolidayCalendar {
  if (input.officeClosureRelief !== false) return input.holidays
  const all = input.holidays
  return {
    isHoliday: (d) => all.isHoliday(d) && !all.closureOnly(d),
    holidayName: (d) => (all.closureOnly(d) ? null : all.holidayName(d)),
    closureOnly: () => false,
    closedForBooking: (d) => all.closedForBooking(d),
  }
}

export function landingRoll(due: CivilDate, input: DueInput): DueResult {
  const { policy } = input
  const holidays = landingHolidays(input)
  if (!countsClosures(policy) || !holidays.closureOnly(due)) return { due, rolledFrom: null }
  const move = closedDayMove(policy, input)
  if (move === 'stay') return { due, rolledFrom: null }
  const rolled = { due: openDayFrom(due, move === 'next' ? 1 : -1, holidays), rolledFrom: due }
  if (!recommendsEarlier(input)) return rolled
  return { ...rolled, recommendedBy: openDayFrom(addDays(due, -1), -1, holidays) }
}
