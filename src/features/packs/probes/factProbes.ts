import { AppError, ErrorIds } from '@/constants/errorIds'
import type { CaseFactContext } from '@/features/lifecycle/facts/caseFacts'
import { evaluateCondition, factContextOf } from '@/features/lifecycle/facts/evaluate'
import type { ClockRule, FactCondition, OnlyWhen } from '@/features/packs/schema'
import { XX_RULES } from '@/test/packs/xx/rules'
import type { CivilDate } from '@/types/civilDate'
import { type FieldProbe, probe } from './probe'

const d = (s: string) => s as CivilDate

const RELATED = 'xx.related'
const REVIEW_OPENED = 'xx.review_opened'
const SR_DECISION = 'xx.sr.decision'

export const PROBE_CONTEXT: CaseFactContext = {
  ...factContextOf({ classification: 'residential', dwellingUnits: 3, afterTheFact: false }),
  events: [
    { key: REVIEW_OPENED, seq: 4, effectiveOn: d('2027-01-10') },
    { key: 'decided', seq: 7, effectiveOn: d('2027-02-10') },
  ],
  clocks: [
    { ruleKey: 'xx.sr.decision', status: 'met', currentDue: d('2027-02-15') },
    { ruleKey: 'xx.sr.decision', status: 'running', currentDue: d('2027-03-31') },
    { ruleKey: 'xx.sr.court_window', status: 'running', currentDue: d('2027-03-16') },
    { ruleKey: 'xx.sr.record_grant', status: 'lapsed', currentDue: d('2027-01-05') },
  ],
  links: [
    {
      kind: RELATED,
      direction: 'incoming',
      endedOn: null,
      targetTransition: 'decide',
      otherState: 'filed',
      otherCategory: 'open',
      otherEvents: [REVIEW_OPENED],
      shape: 'child',
      otherFacts: {
        ...factContextOf({ classification: 'residential', dwellingUnits: 1, afterTheFact: false }),
        events: [{ key: REVIEW_OPENED, seq: 1, effectiveOn: d('2027-01-10') }],
      },
    },
  ],
  holds: [{ kind: 'xx.stay' }],
  bound: [SR_DECISION],
  switches: { 'xx.silence_grants': true },
  today: d('2027-03-20'),
  moveOn: d('2027-01-15'),
}

export type Site = 'onlyWhen' | 'cancelledBy.onlyWhen' | 'length.cases.when'

const SITES: Site[] = ['onlyWhen', 'cancelledBy.onlyWhen', 'length.cases.when']
const CASE_VALUE = 5
const OTHERWISE_VALUE = 9

function xxClock(): ClockRule {
  const rule = XX_RULES[0]
  if (rule === undefined || rule.kind !== 'clock')
    throw new AppError(ErrorIds.PACK_UNKNOWN_RULE, 'xx has no first clock')
  return rule
}

export function clockWithFactAt(site: Site, fact: FactCondition): ClockRule {
  const rule = { ...xxClock(), onlyWhen: undefined, cancelledBy: undefined }
  if (site === 'onlyWhen') return { ...rule, onlyWhen: fact }
  if (site === 'cancelledBy.onlyWhen') {
    return { ...rule, cancelledBy: { event: 'hearing_held', onlyWhen: fact } }
  }
  return {
    ...rule,
    length: {
      unit: 'days',
      cases: [{ when: fact, value: CASE_VALUE }],
      otherwise: OTHERWISE_VALUE,
    },
  }
}

function read(site: Site, rule: ClockRule): unknown {
  const check = (cond: OnlyWhen | undefined): boolean =>
    cond !== undefined && evaluateCondition(PROBE_CONTEXT, cond)
  if (site === 'onlyWhen') return check(rule.onlyWhen)
  if (site === 'cancelledBy.onlyWhen') {
    return typeof rule.cancelledBy === 'object' && check(rule.cancelledBy.onlyWhen)
  }
  if (!('cases' in rule.length)) return null
  const hit = rule.length.cases.find((c) => evaluateCondition(PROBE_CONTEXT, c.when))
  return hit?.value ?? rule.length.otherwise
}

function factOf(site: Site, rule: ClockRule): FactCondition {
  const found =
    site === 'onlyWhen'
      ? rule.onlyWhen
      : site === 'cancelledBy.onlyWhen'
        ? typeof rule.cancelledBy === 'object'
          ? rule.cancelledBy.onlyWhen
          : undefined
        : 'cases' in rule.length
          ? rule.length.cases[0]?.when
          : undefined
  if (found === undefined || Array.isArray(found))
    throw new AppError(ErrorIds.PACK_UNKNOWN_RULE, 'probe site holds no fact')
  return found
}

export interface FactProbeCase {
  path: string
  base: FactCondition
  change(fact: FactCondition): FactCondition
}

const OPENED: FactCondition = { fact: 'event', event: REVIEW_OPENED, occurred: true }
const NEVER: FactCondition = { fact: 'event', event: 'xx.never', occurred: true }
const RUNNING: FactCondition = { fact: 'clock', clock: 'xx.sr.decision', status: 'running' }
const TIMING: FactCondition = {
  fact: 'eventDate',
  event: REVIEW_OPENED,
  onOrBefore: { daysBeforeTransition: 5 },
}
const AT_LEAST: FactCondition = { fact: 'atLeast', n: 1, of: [OPENED, NEVER] }

function mapped<K extends FactCondition['fact']>(
  kind: K,
  change: (fact: Extract<FactCondition, { fact: K }>) => FactCondition,
): (fact: FactCondition) => FactCondition {
  return (fact) => (fact.fact === kind ? change(fact as Extract<FactCondition, { fact: K }>) : fact)
}

type Linked = Extract<FactCondition, { fact: 'linked' }>

const LINKED: Linked = {
  fact: 'linked',
  link: RELATED,
  quantifier: 'any',
  match: {
    direction: 'incoming',
    open: true,
    targetsTransition: ['decide'],
    inCategory: ['open'],
    inState: ['filed'],
    event: REVIEW_OPENED,
    shape: 'child',
    qualifies: { fact: 'event', event: REVIEW_OPENED, occurred: true },
  },
}
const COUNTED: Linked = { ...LINKED, quantifier: 'count', count: { gte: 1, lte: 1 } }
const HELD: FactCondition = { fact: 'hold', kind: 'xx.stay', active: true }
const PASSED: FactCondition = { fact: 'clockDeadline', clock: 'xx.sr.record_grant', passed: true }

function linked(change: (f: Linked) => Linked): (fact: FactCondition) => FactCondition {
  return mapped('linked', change)
}

function linkedCase(path: string, base: Linked, change: (f: Linked) => Linked): FactProbeCase {
  return { path, base, change: linked(change) }
}

const RUNNER_CASES: FactProbeCase[] = [
  linkedCase('link', LINKED, (f) => ({ ...f, link: 'xx.other' })),
  linkedCase('quantifier', LINKED, (f) => ({ ...f, quantifier: 'none' })),
  linkedCase('match.direction', LINKED, (f) => ({
    ...f,
    match: { ...f.match, direction: 'outgoing' },
  })),
  linkedCase('match.open', LINKED, (f) => ({ ...f, match: { ...f.match, open: false } })),
  linkedCase('match.targetsTransition', LINKED, (f) => ({
    ...f,
    match: { ...f.match, targetsTransition: ['xx.nowhere'] },
  })),
  linkedCase('match.inCategory', LINKED, (f) => ({
    ...f,
    match: { ...f.match, inCategory: ['closed_other'] },
  })),
  linkedCase('match.inState', LINKED, (f) => ({
    ...f,
    match: { ...f.match, inState: ['nowhere'] },
  })),
  linkedCase('match.event', LINKED, (f) => ({ ...f, match: { ...f.match, event: 'xx.never' } })),
  linkedCase('match.shape', LINKED, (f) => ({
    ...f,
    match: { ...f.match, shape: 'prerequisite' },
  })),
  linkedCase('match.qualifies', LINKED, (f) => ({
    ...f,
    match: { ...f.match, qualifies: { fact: 'event', event: REVIEW_OPENED, occurred: false } },
  })),
  linkedCase('count.gte', COUNTED, (f) => ({ ...f, count: { gte: 2, lte: 1 } })),
  linkedCase('count.lte', COUNTED, (f) => ({ ...f, count: { gte: 1, lte: 0 } })),
  { path: 'kind', base: HELD, change: mapped('hold', (f) => ({ ...f, kind: 'xx.never' })) },
  {
    path: 'rule',
    base: { fact: 'bound', rule: SR_DECISION },
    change: mapped('bound', (f) => ({ ...f, rule: 'xx.never' })),
  },
  { path: 'active', base: HELD, change: mapped('hold', (f) => ({ ...f, active: false })) },
  {
    path: 'passed',
    base: PASSED,
    change: mapped('clockDeadline', (f) => ({ ...f, passed: false })),
  },
]

export const FACT_PROBE_CASES: FactProbeCase[] = [
  ...RUNNER_CASES,
  { path: 'event', base: OPENED, change: mapped('event', (f) => ({ ...f, event: 'xx.never' })) },
  {
    path: 'occurred',
    base: OPENED,
    change: mapped('event', (f) => ({ ...f, occurred: !f.occurred })),
  },
  { path: 'clock', base: RUNNING, change: mapped('clock', (f) => ({ ...f, clock: 'xx.never' })) },
  { path: 'status', base: RUNNING, change: mapped('clock', (f) => ({ ...f, status: 'met' })) },
  {
    path: 'onOrBefore.daysBeforeTransition',
    base: TIMING,
    change: mapped('eventDate', (f) => ({ ...f, onOrBefore: { daysBeforeTransition: 30 } })),
  },
  {
    path: 'n',
    base: AT_LEAST,
    change: mapped('atLeast', (f) => ({ ...f, n: f.of.length + 1 })),
  },
  { path: 'of', base: AT_LEAST, change: mapped('atLeast', (f) => ({ ...f, of: [NEVER] })) },
]

export function factProbes(): Record<string, FieldProbe> {
  const out: Record<string, FieldProbe> = {}
  for (const site of SITES) {
    for (const c of FACT_PROBE_CASES) {
      out[`clock.${site}.${c.path}`] = probe<ClockRule>({
        base: () => clockWithFactAt(site, c.base),
        mutate: (r) => clockWithFactAt(site, c.change(factOf(site, r))),
        observe: (r) => read(site, r),
      })
    }
  }
  return out
}
