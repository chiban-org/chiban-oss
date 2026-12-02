import { describe, expect, it } from 'vitest'
import { computeDue, type DueInput } from '@/features/clocks/computeDue'
import { describeCounting } from '@/features/clocks/describeCounting'
import { makeHolidayCalendar } from '@/features/clocks/holidayCalendar'
import type { CountingPolicy } from '@/features/packs/schema'
import { XX_RECOMMEND_EARLIER } from '@/test/packs/xx/recommendEarlier'
import type { CivilDate } from '@/types/civilDate'

const d = (s: string) => s as CivilDate
const holidays = makeHolidayCalendar(() => [
  { date: d('2027-02-12'), name: 'Closed' },
  { date: d('2027-02-15'), name: 'Closed' },
])

function inputFor(policy: CountingPolicy, days = 7): DueInput {
  return {
    start: d('2027-02-19'),
    length: { unit: 'days', value: days },
    direction: 'before',
    clockType: 'notice_lead',
    holidays,
    policy,
  }
}

const due = (policy: CountingPolicy) => computeDue(inputFor(policy))

describe('a later cutoff with an earlier recommendation', () => {
  it('moves the cutoff later and recommends the earlier open day', () => {
    expect(due(XX_RECOMMEND_EARLIER.counting)).toEqual({
      due: '2027-02-16',
      rolledFrom: '2027-02-12',
      recommendedBy: '2027-02-11',
    })
  })

  it('sets no recommendation without recommendEarlier', () => {
    const result = due({
      ...XX_RECOMMEND_EARLIER.counting,
      beforeDirection: { move: 'later', citation: 'c' },
    })
    expect(result).toEqual({ due: '2027-02-16', rolledFrom: '2027-02-12' })
    expect(result.recommendedBy).toBeUndefined()
  })

  it('sets no recommendation when the raw day is open', () => {
    const result = computeDue(inputFor(XX_RECOMMEND_EARLIER.counting, 8))
    expect(result).toEqual({ due: '2027-02-11', rolledFrom: null })
  })

  it('states the recommendation in the counting method', () => {
    const input = inputFor(XX_RECOMMEND_EARLIER.counting)
    expect(describeCounting(input, computeDue(input))).toBe(
      '7 calendar days before 2027-02-19. Start day excluded, last day included (Vellmora Calendar Act 2). A last day on a Saturday, Sunday, or legal holiday moves to the next business day (Vellmora Calendar Act 9). Chiban recommends acting by the business day before, 2027-02-11.',
    )
  })
})
