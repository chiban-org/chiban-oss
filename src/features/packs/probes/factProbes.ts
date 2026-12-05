import { AppError, ErrorIds } from '@/constants/errorIds'
import { evaluateCondition, factContextOf } from '@/features/lifecycle/facts/evaluate'
import type { FactContext } from '@/features/lifecycle/facts/types'
import type { ClockRule, FactCondition, OnlyWhen } from '@/features/packs/schema'
import { XX_RULES } from '@/test/packs/xx/rules'
import type { CivilDate } from '@/types/civilDate'
import { type FieldProbe, probe } from './probe'

const d = (s: string) => s as CivilDate

export const PROBE_CONTEXT: FactContext = {
  ...factContextOf({ classification: 'residential', dwellingUnits: 3, afterTheFact: false }),
  events: [
    { key: 'xx.review_opened', seq: 4, effectiveOn: d('2027-01-10') },
    { key: 'decided', seq: 7, effectiveOn: d('2027-02-10') },
  ],
  clocks: [
    { ruleKey: 'xx.sr.decision', status: 'met', currentDue: d('2027-02-15') },
    { ruleKey: 'xx.sr.decision', status: 'running', currentDue: d('2027-03-31') },
    { ruleKey: 'xx.sr.court_window', status: 'running', currentDue: d('2027-03-16') },
  ],
  switches: { 'xx.silence_grants': true },
  today: d('2027-03-20'),
  moveOn: d('2027-01-15'),
}

type Site = 'onlyWhen' | 'cancelledBy.onlyWhen' | 'length.cases.when'

const SITES: Site[] = ['onlyWhen', 'cancelledBy.onlyWhen', 'length.cases.when']
const CASE_VALUE = 5
const OTHERWISE_VALUE = 9

function xxClock(): ClockRule {
  const rule = XX_RULES[0]
  if (rule === undefined || rule.kind !== 'clock')
    throw new AppError(ErrorIds.PACK_UNKNOWN_RULE, 'xx has no first clock')
  return rule
}

function put(site: Site, fact: FactCondition): ClockRule {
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

interface FactProbeCase {
  path: string
  base: FactCondition
  change(fact: FactCondition): FactCondition
}

const OPENED: FactCondition = { fact: 'event', event: 'xx.review_opened', occurred: true }
const NEVER: FactCondition = { fact: 'event', event: 'xx.never', occurred: true }
const RUNNING: FactCondition = { fact: 'clock', clock: 'xx.sr.decision', status: 'running' }
const TIMING: FactCondition = {
  fact: 'eventDate',
  event: 'xx.review_opened',
  onOrBefore: { daysBeforeTransition: 5 },
}
const AT_LEAST: FactCondition = { fact: 'atLeast', n: 1, of: [OPENED, NEVER] }

function mapped<K extends FactCondition['fact']>(
  kind: K,
  change: (fact: Extract<FactCondition, { fact: K }>) => FactCondition,
): (fact: FactCondition) => FactCondition {
  return (fact) => (fact.fact === kind ? change(fact as Extract<FactCondition, { fact: K }>) : fact)
}

const CASES: FactProbeCase[] = [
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
    for (const c of CASES) {
      out[`clock.${site}.${c.path}`] = probe<ClockRule>({
        base: () => put(site, c.base),
        mutate: (r) => put(site, c.change(factOf(site, r))),
        observe: (r) => read(site, r),
      })
    }
  }
  return out
}
