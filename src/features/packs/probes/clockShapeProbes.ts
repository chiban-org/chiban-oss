import { AppError, ErrorIds } from '@/constants/errorIds'
import { checkAdjustment } from '@/features/clocks/adjustClock'
import {
  computeRuleDue,
  keysCancelledBy,
  resolveRuleLength,
  rulesForEvent,
} from '@/features/clocks/ruleEngine'
import { buildTownCalendar } from '@/features/clocks/townCalendar'
import type { ProjectFacts } from '@/features/forms/validateSubmission'
import type { ClockRule, FactCondition, LocalOptionValues } from '@/features/packs/schema'
import { XX_COUNTING, xxHolidays } from '@/test/packs/xx/calendar'
import { XX_CONTINUOUS } from '@/test/packs/xx/continuousLead'
import { XX_MA_CLOCKS } from '@/test/packs/xx/mapAmendmentRules'
import { XX_OPTION_CLOCK_RULE } from '@/test/packs/xx/optionClock'
import {
  XX_RECORDS_CALENDAR,
  XX_RECORDS_CALENDAR_POLICY,
  XX_RTK_RESPONSE_DAYS,
} from '@/test/packs/xx/recordsVocabulary'
import type { CivilDate } from '@/types/civilDate'
import { type FieldProbe, probe } from './probe'

type OptionFact = Extract<FactCondition, { fact: 'localOption' }>

const calendar = buildTownCalendar({ holidays: xxHolidays, counting: XX_COUNTING }, [])
const SUNDAY_RAW_HEARING = '2027-04-18' as CivilDate
const CLOSED_ON = '2027-03-10' as CivilDate
const closedCalendar = buildTownCalendar({ holidays: xxHolidays, counting: XX_COUNTING }, [
  { kind: 'one_off', closedOn: CLOSED_ON, reason: 'Water main', removedOn: null },
])
const profiledCalendar = buildTownCalendar(
  {
    holidays: xxHolidays,
    counting: XX_COUNTING,
    countingProfiles: { [XX_RECORDS_CALENDAR]: XX_RECORDS_CALENDAR_POLICY },
  },
  [],
)
const BASE_FACTS: ProjectFacts = { classification: null, dwellingUnits: null, afterTheFact: false }
const BASE_CONDITION: OptionFact = { fact: 'localOption', option: 'xx.code', is: 'xx.code.b' }
const SNAPSHOTS: LocalOptionValues[] = [
  { 'xx.permits_issued': false, 'xx.code': 'xx.code.b' },
  { 'xx.permits_issued': true, 'xx.code': 'xx.code.a' },
  { 'xx.permits_issued': true, 'xx.code': 'xx.code.b' },
]
const FACT_SETS: ProjectFacts[] = SNAPSHOTS.map((localOptions) => ({ ...BASE_FACTS, localOptions }))
const BOUND = new Set([XX_OPTION_CLOCK_RULE.key])
const OTHER_OPTION: OptionFact = { fact: 'localOption', option: 'xx.permits_issued', is: true }

function withoutContinuous(rule: ClockRule): ClockRule {
  const { continuous: _continuous, ...rest } = rule
  return rest
}

function withoutClosureRelief(rule: ClockRule): ClockRule {
  const { closureRelief: _closureRelief, ...rest } = rule
  return rest
}

function courtWindow(): ClockRule {
  const rule = XX_MA_CLOCKS.find((r) => r.clockType === 'filing_window')
  if (rule === undefined) throw new AppError(ErrorIds.PACK_UNKNOWN_RULE, 'no xx filing window')
  return { ...rule, closureRelief: false }
}

function conditionProbe(
  prepare: (r: ClockRule) => ClockRule,
  observe: (r: ClockRule, facts: ProjectFacts) => unknown,
): FieldProbe {
  return probe<ClockRule>({
    base: () => XX_OPTION_CLOCK_RULE,
    prepare,
    mutate: (r) => ({ ...r, ...swapped(r) }),
    observe: (r) => FACT_SETS.map((facts) => observe(r, facts)),
  })
}

function swapped(r: ClockRule): Partial<ClockRule> {
  if (r.onlyWhen !== undefined && !Array.isArray(r.onlyWhen)) return { onlyWhen: OTHER_OPTION }
  if (typeof r.cancelledBy === 'object') {
    return { cancelledBy: { ...r.cancelledBy, onlyWhen: OTHER_OPTION } }
  }
  if ('cases' in r.length) {
    return {
      length: { ...r.length, cases: r.length.cases.map((c) => ({ ...c, when: OTHER_OPTION })) },
    }
  }
  return {}
}

export function clockShapeProbes(): Record<string, FieldProbe> {
  return {
    'clock.continuous': probe<ClockRule>({
      base: () => XX_CONTINUOUS,
      mutate: withoutContinuous,
      observe: (rule) =>
        computeRuleDue(rule, { unit: 'days', value: 14 }, SUNDAY_RAW_HEARING, calendar),
    }),
    'clock.closureRelief': probe<ClockRule>({
      base: courtWindow,
      mutate: withoutClosureRelief,
      observe: (rule) =>
        computeRuleDue(
          rule,
          { unit: 'days', value: 30 },
          '2027-02-08' as CivilDate,
          closedCalendar,
        ),
    }),
    'clock.countingProfile': probe<ClockRule>({
      base: () => XX_RTK_RESPONSE_DAYS,
      mutate: (r) => ({ ...r, countingProfile: undefined }),
      observe: (rule) =>
        computeRuleDue(
          rule,
          { unit: 'days', value: 5 },
          '2027-01-05' as CivilDate,
          profiledCalendar,
        ),
    }),
    'clock.allowedAdjustments': probe<ClockRule>({
      base: () => XX_OPTION_CLOCK_RULE,
      prepare: (r) => ({ ...r, allowedAdjustments: [] }),
      mutate: (r) => ({ ...r, allowedAdjustments: ['statutory_exception'] }),
      observe: (r) => checkAdjustment(r, { kind: 'statutory_exception' }),
    }),
    'clock.onlyWhen.option': conditionProbe(
      (r) => ({ ...r, onlyWhen: BASE_CONDITION }),
      (r, facts) => rulesForEvent([r], r.startEvent, BOUND, facts).length,
    ),
    'clock.cancelledBy.onlyWhen.option': conditionProbe(
      (r) => ({
        ...r,
        onlyWhen: undefined,
        cancelledBy: { event: 'hearing_held', onlyWhen: BASE_CONDITION },
      }),
      (r, facts) => keysCancelledBy([r], 'hearing_held', facts).length,
    ),
    'clock.length.cases.when.option': conditionProbe(
      (r) => ({
        ...r,
        onlyWhen: undefined,
        length: { unit: 'days', cases: [{ when: BASE_CONDITION, value: 5 }], otherwise: 9 },
      }),
      (r, facts) => resolveRuleLength(r, facts, null, undefined).value,
    ),
  }
}
