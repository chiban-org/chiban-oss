import { AppError, ErrorIds } from '@/constants/errorIds'
import { nextPeriodDue, type RecurringClockRule } from '@/features/clocks/recurrenceRule'
import { imposesRestriction, restrictionFact } from '@/features/clocks/restrictionFact'
import { buildTownCalendar } from '@/features/clocks/townCalendar'
import {
  applicableDeterminationKeys,
  classificationScope,
} from '@/features/determinations/applicable'
import type { ProceedingClassification } from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'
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

function xxVariance(): ProceedingClassification {
  const found = XX_PACK.manifest.classifications.find((c) => c.key === 'xx.board_variance')
  if (found === undefined) throw new AppError(ErrorIds.PACK_UNKNOWN_RULE, 'no xx.board_variance')
  return found
}

export function followUpProbes(): Record<string, FieldProbe> {
  return {
    'classification.landUseRestriction': probe<ProceedingClassification>({
      base: xxVariance,
      mutate: (c) => ({ ...c, landUseRestriction: 'on_approval' }),
      observe: (c) => imposesRestriction(c.landUseRestriction, 'approved'),
    }),
    'classification.determinationKeys': probe<ProceedingClassification>({
      base: () => ({
        ...xxVariance(),
        abutters: null,
        mandatoryRuleKeys: [],
        noticeRequirementKeys: [],
      }),
      mutate: (c) => ({ ...c, determinationKeys: ['xx.wetland_buffer'] }),
      observe: (c) => applicableDeterminationKeys(classificationScope(c)),
    }),
    'classification.restrictionExemptDetermination': probe<ProceedingClassification>({
      base: () => ({ ...xxVariance(), landUseRestriction: 'on_approval' }),
      mutate: (c) => ({ ...c, restrictionExemptDetermination: 'xx.wetland_buffer' }),
      observe: (c) =>
        restrictionFact({ classifications: [c] }, c.key, 'approved', { 'xx.wetland_buffer': true }),
    }),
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
