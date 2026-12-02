import type { DueInput, DueResult } from '@/features/clocks/computeDue'
import { closedDayMoveWording, shortPeriodApplies } from '@/features/clocks/countingRules'

const WEEKEND_AND_HOLIDAY_ROLL = 'A last day on a Saturday, Sunday, or legal holiday moves to the'

function closureLastDay(input: DueInput): string | null {
  const { officeClosures } = input.policy
  if (officeClosures?.intermediate !== 'count' || input.officeClosureRelief === false) return null
  const wording = closedDayMoveWording(input.policy, input)
  if (wording === null) return null
  return `A last day on which the office is closed moves to the ${wording.target} (${officeClosures.citation}).`
}

function recommendation(result: DueResult): string | null {
  return result.recommendedBy === undefined
    ? null
    : `Chiban recommends acting by the business day before, ${result.recommendedBy}.`
}

function withRecommendation(text: string, result: DueResult): string {
  const recommended = recommendation(result)
  return recommended === null ? text : `${text} ${recommended}`
}

export function describeCounting(input: DueInput, result: DueResult): string {
  const { policy } = input
  const relation = input.direction === 'after' ? 'after' : 'before'
  if (input.continuous === true)
    return `${input.length.value} calendar days ${relation} ${input.start}, every day counted. Does not move for weekends or holidays.`
  if (input.length.unit === 'business_days') {
    const counted = `${input.length.value} business days ${relation} ${input.start}. Start day excluded. Saturdays, Sundays, and legal holidays are not counted (${policy.businessDays.citation}).`
    return withRecommendation(
      `${counted} ${closureLastDay(input) ?? 'Does not move after counting.'}`,
      result,
    )
  }
  const unit = input.length.unit === 'days' ? 'calendar days' : 'calendar months'
  if (shortPeriodApplies(policy, input.length)) {
    const short = `${input.length.value} ${unit} ${relation} ${input.start}. Start day excluded. Periods under ${policy.shortPeriod.underDays} days do not count Saturdays, Sundays, or legal holidays (${policy.shortPeriod.citation}).`
    const closureNote = closureLastDay(input)
    return withRecommendation(closureNote === null ? short : `${short} ${closureNote}`, result)
  }
  const base = `${input.length.value} ${unit} ${relation} ${input.start}. Start day excluded, last day included (${policy.dayCounting.citation}).`
  const wording = closedDayMoveWording(policy, input)
  if (wording !== null) {
    const rolled = `${base} ${WEEKEND_AND_HOLIDAY_ROLL} ${wording.target} (${wording.citation}).`
    return withRecommendation(rolled, result)
  }
  if (input.clockType === 'action_due' || input.clockType === 'filing_window')
    return `${base} Does not move for weekends or holidays.`
  return base
}
