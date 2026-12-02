import { checkAdjustment } from '@/features/clocks/adjustClock'
import { keysCancelledBy, resolveRuleLength, rulesForEvent } from '@/features/clocks/ruleEngine'
import type { ProjectFacts } from '@/features/forms/validateSubmission'
import type { ClockRule, FactCondition, LocalOptionValues } from '@/features/packs/schema'
import { XX_OPTION_CLOCK_RULE } from '@/test/packs/xx/optionClock'
import { type FieldProbe, probe } from './probe'

type OptionFact = Extract<FactCondition, { fact: 'localOption' }>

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
