import { computeRuleDue } from '@/features/clocks/ruleEngine'
import { packTownCalendar } from '@/features/packs/holidays'
import { clockRule, type FieldProbe, probe } from '@/features/packs/probes/probe'
import type { ClockRule } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

const SUNDAY_HEARING = '2027-04-18' as CivilDate

export function clockShapeProbes(): Record<string, FieldProbe> {
  return {
    'clock.continuous': probe<ClockRule>({
      base: () => clockRule('nh.pb.notice.mail'),
      prepare: (rule) => ({
        ...rule,
        direction: 'before',
        length: { unit: 'business_days', value: 5 },
      }),
      mutate: (rule) => ({ ...rule, continuous: true }),
      observe: (rule) =>
        computeRuleDue(
          rule,
          { unit: 'business_days', value: 5 },
          SUNDAY_HEARING,
          packTownCalendar(),
        ),
    }),
  }
}
