import { describe, expect, it } from 'vitest'
import { describeCounting } from '@/features/clocks/describeCounting'
import { computeRuleDue, dueInputFor } from '@/features/clocks/ruleEngine'
import { buildTownCalendar } from '@/features/clocks/townCalendar'
import type { ClockRule } from '@/features/packs/schema'
import { XX_COUNTING, xxHolidays } from '@/test/packs/xx/calendar'
import { XX_CONTINUOUS } from '@/test/packs/xx/continuousLead'
import type { CivilDate } from '@/types/civilDate'

const calendar = buildTownCalendar({ holidays: xxHolidays, counting: XX_COUNTING }, [])
const length = { unit: 'days' as const, value: 14 }

function withoutContinuous(rule: ClockRule): ClockRule {
  const { continuous: _continuous, ...rest } = rule
  return rest
}

const due = (rule: ClockRule, hearing: string) =>
  computeRuleDue(rule, length, hearing as CivilDate, calendar)

describe('continuous clocks', () => {
  it('counts a continuous 14-day lead on every calendar day and never rolls', () => {
    expect(due(XX_CONTINUOUS, '2027-04-18')).toEqual({ due: '2027-04-04', rolledFrom: null })
  })

  it('rolls the same lead earlier when it is not continuous', () => {
    expect(due(withoutContinuous(XX_CONTINUOUS), '2027-04-18')).toEqual({
      due: '2027-04-02',
      rolledFrom: '2027-04-04',
    })
  })

  it('does not apply the short-period skip to a continuous clock', () => {
    const short = { unit: 'days' as const, value: 5 }
    expect(computeRuleDue(XX_CONTINUOUS, short, '2027-04-18' as CivilDate, calendar)).toEqual({
      due: '2027-04-13',
      rolledFrom: null,
    })
  })

  it('describes every day as counted and no move', () => {
    const input = dueInputFor(XX_CONTINUOUS, length, '2027-04-18' as CivilDate, calendar)
    expect(describeCounting(input, due(XX_CONTINUOUS, '2027-04-18'))).toBe(
      '14 calendar days before 2027-04-18, every day counted. Does not move for weekends or holidays.',
    )
  })
})
