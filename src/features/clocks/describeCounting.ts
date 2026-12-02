import type { DueInput, DueResult } from '@/features/clocks/computeDue'
import { closedDayMoveWording, shortPeriodApplies } from '@/features/clocks/countingRules'

const WEEKEND_AND_HOLIDAY_ROLL = 'A last day on a Saturday, Sunday, or legal holiday moves to the'

export function describeCounting(input: DueInput, _result: DueResult): string {
  const { policy } = input
  const relation = input.direction === 'after' ? 'after' : 'before'
  if (input.continuous === true) {
    return `${input.length.value} calendar days ${relation} ${input.start}, every day counted. Does not move for weekends or holidays.`
  }
  if (input.length.unit === 'business_days') {
    return `${input.length.value} business days ${relation} ${input.start}. Start day excluded. Saturdays, Sundays, and legal holidays are not counted (${policy.businessDays.citation}). Does not move after counting.`
  }
  const unit = input.length.unit === 'days' ? 'calendar days' : 'calendar months'
  if (shortPeriodApplies(policy, input.length)) {
    return `${input.length.value} ${unit} ${relation} ${input.start}. Start day excluded. Periods under ${policy.shortPeriod.underDays} days do not count Saturdays, Sundays, or legal holidays (${policy.shortPeriod.citation}).`
  }
  const base = `${input.length.value} ${unit} ${relation} ${input.start}. Start day excluded, last day included (${policy.dayCounting.citation}).`
  const wording = closedDayMoveWording(policy, input)
  if (wording !== null)
    return `${base} ${WEEKEND_AND_HOLIDAY_ROLL} ${wording.target} (${wording.citation}).`
  if (input.clockType === 'action_due' || input.clockType === 'filing_window')
    return `${base} Does not move for weekends or holidays.`
  return base
}
