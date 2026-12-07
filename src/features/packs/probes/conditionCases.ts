import type { CaseFactContext } from '@/features/lifecycle/facts/caseFacts'
import type { FactCondition, OnlyWhen } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { FACT_PROBE_CASES, PROBE_CONTEXT } from './factProbes'
import { type FieldProbe, probe } from './probe'

export const CONDITION_CONTEXT: CaseFactContext = {
  ...PROBE_CONTEXT,
  facts: {
    ...PROBE_CONTEXT.facts,
    determinations: { 'xx.wetland_buffer': true },
    localOptions: { 'xx.probe_option': 'kept' },
  },
  slots: [
    {
      slot: 'xx.examiner',
      boundBy: 'town',
      boardType: 'review_panel',
      legalEffect: 'recommendation',
      boundOn: '2027-01-01' as CivilDate,
      endedOn: null,
    },
  ],
}

export interface ConditionCase {
  path: string
  base: OnlyWhen
  changed: OnlyWhen
}

type SlotFact = Extract<FactCondition, { fact: 'slot' }>

export const EXAMINER: SlotFact = {
  fact: 'slot',
  slot: 'xx.examiner',
  boundBy: 'town',
  boardType: 'review_panel',
  legalEffect: 'recommendation',
}

export const SLOT_CHANGES: Record<string, (f: SlotFact) => SlotFact> = {
  slot: (f) => ({ ...f, slot: 'xx.nope' }),
  boundBy: (f) => ({ ...f, boundBy: 'agreement' }),
  boardType: (f) => ({ ...f, boardType: 'land_board' }),
  legalEffect: (f) => ({ ...f, legalEffect: 'final' }),
}

const RESIDENTIAL: FactCondition = { fact: 'classification', in: ['residential'] }
const WETLAND: FactCondition = { fact: 'determination', key: 'xx.wetland_buffer', is: true }
const OPTION: FactCondition = { fact: 'localOption', option: 'xx.probe_option', is: 'kept' }

const LEGACY_CASES: ConditionCase[] = [
  {
    path: '',
    base: RESIDENTIAL,
    changed: [RESIDENTIAL, { fact: 'classification', in: ['nonresidential'] }],
  },
  { path: 'fact', base: RESIDENTIAL, changed: { fact: 'dwellingUnits', gt: 5 } },
  {
    path: 'in',
    base: RESIDENTIAL,
    changed: { fact: 'classification', in: ['nonresidential'] },
  },
  {
    path: 'gt',
    base: { fact: 'dwellingUnits', gt: 1 },
    changed: { fact: 'dwellingUnits', gt: 5 },
  },
  { path: 'key', base: WETLAND, changed: { ...WETLAND, key: 'xx.other' } },
  { path: 'is', base: WETLAND, changed: { ...WETLAND, is: false } },
  { path: 'option', base: OPTION, changed: { ...OPTION, option: 'xx.other_option' } },
]

const RUNNER_CASES: ConditionCase[] = FACT_PROBE_CASES.map((c) => ({
  path: c.path,
  base: c.base,
  changed: c.change(c.base),
}))

const SLOT_CASES: ConditionCase[] = Object.entries(SLOT_CHANGES).map(([path, change]) => ({
  path,
  base: EXAMINER,
  changed: change(EXAMINER),
}))

export const CONDITION_CASES: ConditionCase[] = [...LEGACY_CASES, ...RUNNER_CASES, ...SLOT_CASES]

export function conditionProbesAt(
  site: string,
  observe: (condition: OnlyWhen) => unknown,
): Record<string, FieldProbe> {
  return Object.fromEntries(
    CONDITION_CASES.map((c) => [
      c.path === '' ? site : `${site}.${c.path}`,
      probe<OnlyWhen>({ base: () => c.base, mutate: () => c.changed, observe }),
    ]),
  )
}
