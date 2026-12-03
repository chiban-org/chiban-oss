import { nextPeriodDue, type RecurringClockRule } from '@/features/clocks/recurrenceRule'
import { buildTownCalendar } from '@/features/clocks/townCalendar'
import { XX_COUNTING } from '@/test/packs/xx/calendar'
import { REVIEW_RULE } from '@/test/packs/xx/permitReview'
import type { CivilDate } from '@/types/civilDate'
import { type FieldProbe, probe } from './probe'

const EMPTY_CALENDAR = buildTownCalendar({ holidays: () => [], counting: XX_COUNTING }, [])
const REVIEWED_ON = '2028-02-22' as CivilDate

const recurrenceProbe = (mutate: (r: RecurringClockRule) => RecurringClockRule): FieldProbe =>
  probe<RecurringClockRule>({
    base: () => REVIEW_RULE,
    mutate,
    observe: (r) => nextPeriodDue(r, REVIEWED_ON, EMPTY_CALENDAR),
  })

export function followUpProbes(): Record<string, FieldProbe> {
  return {
    'clock.recurrence.every.value': recurrenceProbe((r) => ({
      ...r,
      recurrence: { every: { ...r.recurrence.every, value: 6 } },
    })),
    'clock.recurrence.every.unit': recurrenceProbe((r) => ({
      ...r,
      recurrence: { every: { ...r.recurrence.every, unit: 'days' as 'months' } },
    })),
  }
}
