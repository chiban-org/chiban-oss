import { describe, expect, it } from 'vitest'
import { computeRuleDue } from '@/features/clocks/ruleEngine'
import { buildTownCalendar } from '@/features/clocks/townCalendar'
import type { ClockRule } from '@/features/packs/schema'
import { XX_COUNTING, xxHolidays } from '@/test/packs/xx/calendar'
import { XX_MA_CLOCKS } from '@/test/packs/xx/mapAmendmentRules'
import type { CivilDate } from '@/types/civilDate'

const d = (s: string) => s as CivilDate

const calendar = buildTownCalendar({ holidays: xxHolidays, counting: XX_COUNTING }, [
  { kind: 'one_off', closedOn: d('2027-03-10'), reason: 'Water main', removedOn: null },
])

function courtWindow(): ClockRule {
  const rule = XX_MA_CLOCKS.find((r) => r.key === 'xx.appeal.map_court')
  if (rule === undefined) throw new Error('no court window')
  return rule
}

const dueFrom = (rule: ClockRule) =>
  computeRuleDue(rule, { unit: 'days', value: 30 }, d('2027-02-08'), calendar)

describe('a clock that turns off office closure relief', () => {
  it('rolls a court window that lands on a one-off office closure by default', () => {
    expect(dueFrom(courtWindow())).toEqual({ due: '2027-03-11', rolledFrom: '2027-03-10' })
  })

  it('keeps the last day on the closure when the rule turns closure relief off', () => {
    expect(dueFrom({ ...courtWindow(), closureRelief: false })).toEqual({
      due: '2027-03-10',
      rolledFrom: null,
    })
  })

  it('still rolls a last day that lands on a weekend', () => {
    expect(
      computeRuleDue(
        { ...courtWindow(), closureRelief: false },
        { unit: 'days', value: 30 },
        d('2027-02-11'),
        calendar,
      ),
    ).toEqual({ due: '2027-03-15', rolledFrom: '2027-03-13' })
  })
})
