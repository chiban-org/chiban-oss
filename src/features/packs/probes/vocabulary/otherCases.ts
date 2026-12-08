import type { CaseFactContext } from '@/features/lifecycle/facts/caseFacts'
import { evaluateCondition } from '@/features/lifecycle/facts/evaluate'
import { encodeAnswer } from '@/features/lifecycle/vocabulary/otherCases/answers'
import { PartyKindSchema } from '@/features/lifecycle/vocabulary/otherCases/partyFact'
import type { FactCondition } from '@/features/packs/schema'
import { PROBE_CONTEXT } from '../factProbes'
import { type FieldProbe, probe } from '../probe'

const CONDITION_SITES = [
  'clock.onlyWhen',
  'clock.cancelledBy.onlyWhen',
  'clock.length.cases.when',
  'gate.condition',
  'hold_kind.requires',
  'link_kind.delivers.to.qualifies',
  'link_kind.holdsReach.to.qualifies',
  'disclosure.disclosable',
]

const LOADED_ONLY = [
  'of.event',
  'of.stepType',
  'scope',
  'links',
  'match',
  'kinds',
  'where.inCategory',
  'where.event',
  'toleranceFt',
  'quantity',
  'role',
]

interface OtherCaseProbe {
  path: string
  base: FactCondition
  changed: FactCondition
  loaded: unknown
}

const AT_LEAST: FactCondition = {
  fact: 'count',
  of: { event: 'xx.hearing_continued' },
  scope: 'case',
  gte: 2,
}
const AT_MOST: FactCondition = { fact: 'count', of: { stepType: 'hearing' }, scope: 'case', lte: 2 }

const IN_STANDING: FactCondition = {
  fact: 'registeredParty',
  role: 'xx.reviewing_provider',
  status: ['active'],
}

const RECENT = (
  within: { days: number } | { months: number } | { calendarYear: true },
): FactCondition => ({
  fact: 'history',
  match: 'parcel',
  kinds: ['application'],
  within,
  count: { gte: 1 },
})

const CASES: OtherCaseProbe[] = [
  { path: 'gte', base: AT_LEAST, changed: { ...AT_LEAST, gte: 3 }, loaded: { n: 2 } },
  { path: 'lte', base: AT_MOST, changed: { ...AT_MOST, lte: 1 }, loaded: { n: 2 } },
  {
    path: 'within.days',
    base: RECENT({ days: 30 }),
    changed: RECENT({ days: 10 }),
    loaded: { candidates: [{ on: '2027-01-01' }] },
  },
  {
    path: 'within.months',
    base: RECENT({ months: 2 }),
    changed: RECENT({ months: 1 }),
    loaded: { candidates: [{ on: '2026-11-20' }] },
  },
  {
    path: 'within.calendarYear',
    base: RECENT({ calendarYear: true }),
    changed: RECENT({ days: 30 }),
    loaded: { candidates: [{ on: '2026-12-20' }] },
  },
  {
    path: 'credentialValid',
    base: { ...IN_STANDING, credentialValid: true },
    changed: IN_STANDING,
    loaded: [{ id: 'p', status: 'active', credential: true, expiresOn: '2027-01-01' }],
  },
]

function contextFor(cond: FactCondition, loaded: unknown): CaseFactContext {
  return { ...PROBE_CONTEXT, vocabulary: encodeAnswer(cond, loaded) }
}

function caseProbe(c: OtherCaseProbe): FieldProbe {
  return probe<FactCondition>({
    base: () => c.base,
    mutate: () => c.changed,
    observe: (cond) => evaluateCondition(contextFor(cond, c.loaded), cond),
  })
}

export function probes(): Record<string, FieldProbe> {
  return Object.fromEntries(
    CONDITION_SITES.flatMap((site) => CASES.map((c) => [`${site}.${c.path}`, caseProbe(c)])),
  )
}

export const KIND_SCHEMAS = { party_kind: PartyKindSchema }
export const FIELDS_WITHOUT_CONSUMER: readonly string[] = [
  'party_kind.label',
  'party_kind.credentialLabel',
  'party_kind.citation.label',
  'party_kind.citation.url',
]
export const FIELDS_WITHOUT_A_SYNCHRONOUS_READER: readonly string[] = [
  'party_kind.key',
  ...CONDITION_SITES.flatMap((site) => LOADED_ONLY.map((path) => `${site}.${path}`)),
]
