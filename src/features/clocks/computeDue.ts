import { isSkippedDay, landingRoll } from '@/features/clocks/closureCounting'
import { closedDayMove, shortPeriodApplies } from '@/features/clocks/countingRules'
import type { HolidayCalendar } from '@/features/clocks/holidayCalendar'
import type { CountingPolicy } from '@/features/packs/schema'
import { addDays, addMonthsClamped, type CivilDate, dayOfWeek } from '@/types/civilDate'

export type ClockType = 'action_due' | 'filing_window' | 'notice_lead' | 'exercise_by'

export interface DueInput {
  start: CivilDate
  length: { unit: 'days' | 'months' | 'business_days'; value: number }
  direction: 'after' | 'before'
  clockType: ClockType
  holidays: HolidayCalendar
  policy: CountingPolicy
  continuous?: true
}

export interface DueResult {
  due: CivilDate
  rolledFrom: CivilDate | null
  recommendedBy?: CivilDate
}

export function isNonBusinessDay(d: CivilDate, holidays: HolidayCalendar): boolean {
  const dow = dayOfWeek(d)
  return dow === 0 || dow === 6 || holidays.isHoliday(d)
}

function stepBusinessDays(
  start: CivilDate,
  count: number,
  step: 1 | -1,
  holidays: HolidayCalendar,
  policy: CountingPolicy,
): CivilDate {
  let due = start
  let remaining = count
  while (remaining > 0) {
    due = addDays(due, step)
    if (!isSkippedDay(due, holidays, policy)) remaining -= 1
  }
  return due
}

export function rollToOpenDay(from: CivilDate, step: 1 | -1, holidays: HolidayCalendar): CivilDate {
  let day = from
  while (isNonBusinessDay(day, holidays)) day = addDays(day, step)
  return day
}

function recommendsEarlier(input: DueInput): boolean {
  const { beforeDirection } = input.policy
  return (
    input.direction === 'before' &&
    beforeDirection.move === 'later' &&
    beforeDirection.recommendEarlier === true
  )
}

export function computeDue(input: DueInput): DueResult {
  const step = input.direction === 'after' ? 1 : -1
  if (input.continuous === true)
    return { due: addDays(input.start, step * input.length.value), rolledFrom: null }
  if (input.length.unit === 'business_days' || shortPeriodApplies(input.policy, input.length)) {
    return landingRoll(
      stepBusinessDays(input.start, input.length.value, step, input.holidays, input.policy),
      input,
    )
  }
  const signed = step * input.length.value
  const raw =
    input.length.unit === 'days'
      ? addDays(input.start, signed)
      : addMonthsClamped(input.start, signed)
  const move = closedDayMove(input.policy, input)
  if (move === 'stay' || !isNonBusinessDay(raw, input.holidays))
    return { due: raw, rolledFrom: null }
  const due = rollToOpenDay(raw, move === 'next' ? 1 : -1, input.holidays)
  if (recommendsEarlier(input)) {
    return {
      due,
      rolledFrom: raw,
      recommendedBy: rollToOpenDay(addDays(raw, -1), -1, input.holidays),
    }
  }
  return { due, rolledFrom: raw }
}
