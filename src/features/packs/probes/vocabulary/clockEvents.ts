import {
  boundedDue,
  type LinkedBound,
  type LinkedCaseFacts,
  linkedBoundDate,
} from '@/features/lifecycle/clocks/linkedBoundRule'
import { restartsOn } from '@/features/lifecycle/clocks/restartRule'
import type { ClockRule } from '@/features/packs/schema'
import { addDays, type CivilDate } from '@/types/civilDate'
import { clockRule, type FieldProbe, probe } from '../probe'

const PROBED_CLOCK = 'nh.bp.decision'
const QUALIFYING = 'inspection_passed'
const d = (s: string) => s as CivilDate

const LINKED: LinkedCaseFacts[] = [
  {
    link: 'nh.first',
    events: [
      { key: 'decided', seq: 1, effectiveOn: d('2027-03-01') },
      { key: 'issued', seq: 2, effectiveOn: d('2027-03-20') },
    ],
    clocks: [
      { ruleKey: 'nh.one', currentDue: d('2027-04-01') },
      { ruleKey: 'nh.two', currentDue: d('2027-05-01') },
    ],
  },
  {
    link: 'nh.second',
    events: [{ key: 'decided', seq: 1, effectiveOn: d('2027-06-01') }],
    clocks: [{ ruleKey: 'nh.one', currentDue: d('2027-07-01') }],
  },
]
const BY_EVENT: LinkedBound = { link: 'nh.first', event: 'decided', plusDays: 5 }
const BY_CLOCK: LinkedBound = { link: 'nh.first', clock: 'nh.one', plusDays: 0 }

function boundOutcome(r: ClockRule) {
  const date = (bound: LinkedBound | undefined, pick: 'latest' | 'earliest') =>
    bound === undefined ? null : linkedBoundDate(bound, LINKED, addDays, pick)
  return [d('2027-01-10'), d('2027-12-31')].map((due) =>
    boundedDue(due, date(r.bounds?.floor, 'latest'), date(r.bounds?.ceiling, 'earliest')),
  )
}

function boundProbe(
  side: 'floor' | 'ceiling',
  base: LinkedBound,
  change: Partial<LinkedBound>,
): FieldProbe {
  return probe<ClockRule>({
    base: () => clockRule(PROBED_CLOCK),
    prepare: (r) => ({ ...r, bounds: { [side]: base } }),
    mutate: (r) => ({ ...r, bounds: { [side]: { ...base, ...change } } }),
    observe: boundOutcome,
  })
}

function sideProbes(side: 'floor' | 'ceiling'): Record<string, FieldProbe> {
  const at = `clock.bounds.${side}`
  return {
    [`${at}.link`]: boundProbe(side, BY_EVENT, { link: 'nh.second' }),
    [`${at}.event`]: boundProbe(side, BY_EVENT, { event: 'issued' }),
    [`${at}.plusDays`]: boundProbe(side, BY_EVENT, { plusDays: 9 }),
    [`${at}.clock`]: boundProbe(side, BY_CLOCK, { clock: 'nh.two' }),
  }
}

export function probes(): Record<string, FieldProbe> {
  return {
    'clock.restartOn': probe<ClockRule>({
      base: () => clockRule(PROBED_CLOCK),
      prepare: (r) => ({ ...r, restartOn: [QUALIFYING] }),
      mutate: (r) => ({ ...r, restartOn: ['inspection_recorded'] }),
      observe: (r) => restartsOn(r, QUALIFYING),
    }),
    ...sideProbes('floor'),
    ...sideProbes('ceiling'),
  }
}

export const KIND_SCHEMAS = {}
export const FIELDS_WITHOUT_CONSUMER: readonly string[] = []
export const FIELDS_WITHOUT_A_SYNCHRONOUS_READER: readonly string[] = []
