import { computeRuleDue } from '@/features/clocks/ruleEngine'
import { buildTownCalendar } from '@/features/clocks/townCalendar'
import type { ClockRule } from '@/features/packs/schema'
import { XX_COUNTING, xxHolidays } from '@/test/packs/xx/calendar'
import { XX_CONTINUOUS } from '@/test/packs/xx/continuousLead'
import type { CivilDate } from '@/types/civilDate'
import { type FieldProbe, probe } from './probe'

const calendar = buildTownCalendar({ holidays: xxHolidays, counting: XX_COUNTING }, [])
const SUNDAY_RAW_HEARING = '2027-04-18' as CivilDate

function withoutContinuous(rule: ClockRule): ClockRule {
  const { continuous: _continuous, ...rest } = rule
  return rest
}

export function clockShapeProbes(): Record<string, FieldProbe> {
  return {
    'clock.continuous': probe<ClockRule>({
      base: () => XX_CONTINUOUS,
      mutate: withoutContinuous,
      observe: (rule) =>
        computeRuleDue(rule, { unit: 'days', value: 14 }, SUNDAY_RAW_HEARING, calendar),
    }),
  }
}
