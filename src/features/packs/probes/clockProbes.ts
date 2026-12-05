import type { clocks } from '@/db/schema'
import { checkAdjustment } from '@/features/clocks/adjustClock'
import { explainClock, START_EVENT_LABELS } from '@/features/clocks/explainClock'
import { meetingBoundSpec } from '@/features/clocks/meetingBound'
import { operationOfLawEffects } from '@/features/clocks/operationOfLawRule'
import { relianceFloorDue } from '@/features/clocks/relianceFloor'
import {
  computeRuleDue,
  keysCancelledBy,
  keysOnlyIfHearingScheduled,
  keysSatisfiedByCompletion,
  keysSatisfiedByDecision,
  keysSatisfiedByInspection,
  resolveRuleLength,
  rulesForEvent,
} from '@/features/clocks/ruleEngine'
import type { ProjectFacts } from '@/features/forms/validateSubmission'
import { packTownCalendar } from '@/features/packs/holidays'
import { loadPack } from '@/features/packs/loadPack'
import type {
  ClockConsequence,
  ClockRule,
  OperationOfLawConsequence,
  PackRule,
  StartEvent,
} from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { attempt, clockRule, type FieldProbe, packRule, probe } from './probe'
import { observeRule, ruleProbes } from './ruleProbes'

const DECISION = 'nh.bp.decision'
const MAINE_SHAPE = {
  kind: 'by_operation_of_law',
  trigger: 'automatic',
  result: 'refused',
  satisfiedBy: 'decision_notice',
  showsOutcomeAndAppeal: true,
} as const

export const ALL_POLICY_FIELDS = ['policy', 'floor', 'ceiling', 'default', 'range.min', 'range.max']
const d = (s: string) => s as CivilDate
const FACT_SETS: ProjectFacts[] = [
  { classification: 'nonresidential', dwellingUnits: null, afterTheFact: false },
  { classification: 'residential', dwellingUnits: 1, afterTheFact: false },
  { classification: 'residential', dwellingUnits: 5, afterTheFact: false },
  { classification: 'residential', dwellingUnits: 11, afterTheFact: false },
  {
    classification: 'residential',
    dwellingUnits: 1,
    afterTheFact: false,
    determinations: { 'nh.regional_impact': true },
  },
]
const START_DATES = ['2026-10-04', '2027-03-04', '2027-06-04', '2027-11-25'].map(d)
const EVENTS = Object.keys(START_EVENT_LABELS)

function syntheticClock(rule: ClockRule): typeof clocks.$inferSelect {
  return {
    id: 'c1',
    applicationId: 'a1',
    caseKind: 'application',
    caseId: 'a1',
    startedByEventSeq: null,
    ruleKey: rule.key,
    ruleVersion: rule.version,
    packVersion: '0',
    startEvent: 'application_completed',
    startDate: '2027-03-01',
    lengthValue: 30,
    lengthUnit: 'days',
    countingMethod: 'm',
    computedDue: '2027-03-31',
    currentDue: '2027-03-31',
    rolledFrom: null,
    status: 'running',
    metOn: null,
    source: 'pack_rule',
    replacedDue: null,
    supersededBy: null,
    supersededReason: null,
    createdAt: new Date(0),
  }
}

function observeClock(rule: ClockRule, original: ClockRule): unknown {
  const settingKey = 'fromSetting' in rule.length ? rule.length.fromSetting : null
  const found = settingKey === null ? null : attempt(() => packRule(settingKey))
  const settingRule: PackRule | null = found === 'throws' ? null : found
  const lengths = FACT_SETS.map((f) =>
    attempt(() => resolveRuleLength(rule, f, settingRule, undefined)),
  )
  const dues = lengths.map((l) =>
    l === 'throws'
      ? l
      : START_DATES.map((s) =>
          computeRuleDue(rule, { unit: l.unit, value: l.value }, s, packTownCalendar()),
        ),
  )
  return {
    generic: observeRule(rule, original),
    explanation: explainClock(syntheticClock(rule), [], rule, d('2027-03-20')),
    lengths,
    dues,
    townLength: attempt(() =>
      resolveRuleLength(rule, FACT_SETS[1] as ProjectFacts, settingRule, 18),
    ),
    relianceFloors: ['2028-01-10', '2029-02-01'].map((on) => relianceFloorDue(rule, d(on))),
    cancelled: EVENTS.map((e) => keysCancelledBy([rule], e).length),
    satisfiedByDecision: keysSatisfiedByDecision([rule]).length,
    satisfiedByInspection: keysSatisfiedByInspection([rule]).length,
    satisfiedByCompletion: keysSatisfiedByCompletion([rule]).length,
    hearingScheduled: keysOnlyIfHearingScheduled([rule]).length,
    meetingBound: attempt(() => meetingBoundSpec(rule, loadPack())),
    started: EVENTS.map((e) => rulesForEvent([rule], e, new Set([original.key])).length),
    operationOfLaw: operationOfLawEffects(rule),
    adjustments: [
      checkAdjustment(rule, { kind: 'extension' }),
      checkAdjustment(rule, { kind: 'extension', applicantConsent: true }),
      checkAdjustment(rule, { kind: 'waiver' }),
    ],
  }
}

type Mutator = (r: ClockRule) => ClockRule

function clockProbe(baseKey: string, mutate: Mutator): FieldProbe {
  return probe<ClockRule>({ base: () => clockRule(baseKey), mutate, observe: observeClock })
}

function operationOfLawProbe(change: Partial<OperationOfLawConsequence>): FieldProbe {
  return probe<ClockRule>({
    base: () => clockRule(DECISION),
    prepare: (r) => ({ ...r, consequence: { ...MAINE_SHAPE, text: r.consequence.text } }),
    mutate: (r) => ({ ...r, consequence: { ...r.consequence, ...change } as ClockConsequence }),
    observe: observeClock,
  })
}

function mapCases(
  r: ClockRule,
  fn: (c: { when: unknown; value: number }, i: number) => unknown,
): ClockRule {
  if (!('cases' in r.length)) return r
  const cases = r.length.cases.map((c, i) => fn(c, i)) as typeof r.length.cases
  return { ...r, length: { ...r.length, cases } }
}

export function clockProbes(): Record<string, FieldProbe> {
  const probes: Record<string, FieldProbe> = {
    ...ruleProbes('clock', DECISION, ALL_POLICY_FIELDS),
    'clock.clockType': clockProbe('nh.bp.regional_impact_comment', (r) => ({
      ...r,
      clockType: 'action_due',
    })),
    'clock.whose': clockProbe(DECISION, (r) => ({ ...r, whose: 'board' })),
    'clock.startEvent': clockProbe(DECISION, (r) => ({
      ...r,
      startEvent: 'permit_issued',
    })),
    'clock.direction': clockProbe(DECISION, (r) => ({ ...r, direction: 'before' })),
    'clock.length.unit': clockProbe('nh.bp.regional_impact_comment', (r) => ({
      ...r,
      length: { unit: 'months', value: 30 },
    })),
    'clock.length.value': clockProbe('nh.bp.regional_impact_comment', (r) => ({
      ...r,
      length: { unit: 'days', value: 45 },
    })),
    'clock.length.otherwise': clockProbe(DECISION, (r) =>
      'cases' in r.length ? { ...r, length: { ...r.length, otherwise: 14 } } : r,
    ),
    'clock.length.fromSetting': clockProbe('town.bp.expiration', (r) => ({
      ...r,
      length: { unit: 'months', fromSetting: 'nh.code.technical_requirements' },
    })),
    'clock.length.cases.value': clockProbe(DECISION, (r) =>
      mapCases(r, (c, i) => (i === 0 ? { ...c, value: 90 } : c)),
    ),
    'clock.length.cases.when.fact': clockProbe(DECISION, (r) =>
      mapCases(r, (c, i) =>
        i === 1 ? { ...c, when: { fact: 'classification', in: ['residential'] } } : c,
      ),
    ),
    'clock.length.cases.when.in': clockProbe(DECISION, (r) =>
      mapCases(r, (c, i) =>
        i === 0 ? { ...c, when: { fact: 'classification', in: ['residential'] } } : c,
      ),
    ),
    'clock.length.cases.when.key': clockProbe('nh.pb.decision', (r) =>
      mapCases(r, (c, i) =>
        i === 0 ? { ...c, when: { fact: 'determination', key: 'nh.des_proximity', is: true } } : c,
      ),
    ),
    'clock.length.cases.when.is': clockProbe('nh.pb.decision', (r) =>
      mapCases(r, (c, i) =>
        i === 0
          ? { ...c, when: { fact: 'determination', key: 'nh.regional_impact', is: false } }
          : c,
      ),
    ),
    'clock.length.earlierOfNextRegularMeeting.boardKind': clockProbe('nh.pb.completeness', (r) =>
      'earlierOfNextRegularMeeting' in r.length
        ? {
            ...r,
            length: {
              ...r.length,
              earlierOfNextRegularMeeting: {
                ...r.length.earlierOfNextRegularMeeting,
                boardKind: 'zba',
              },
            },
          }
        : r,
    ),
    'clock.length.earlierOfNextRegularMeeting.noticeRuleKey': clockProbe(
      'nh.pb.completeness',
      (r) =>
        'earlierOfNextRegularMeeting' in r.length
          ? {
              ...r,
              length: {
                ...r.length,
                earlierOfNextRegularMeeting: {
                  ...r.length.earlierOfNextRegularMeeting,
                  noticeRuleKey: 'nh.zba.notice.mail',
                },
              },
            }
          : r,
    ),
    'clock.length.cases.when.gt': clockProbe(DECISION, (r) =>
      mapCases(r, (c, i) => (i === 1 ? { ...c, when: { fact: 'dwellingUnits', gt: 0 } } : c)),
    ),
    'clock.consequence.kind': clockProbe(DECISION, (r) => ({
      ...r,
      consequence: {
        kind: 'by_operation_of_law',
        text: r.consequence.text,
        trigger: 'automatic',
        result: 'refused',
        satisfiedBy: 'decision_notice',
        showsOutcomeAndAppeal: true,
      },
    })),
    'clock.consequence.trigger': operationOfLawProbe({ trigger: 'on_request' }),
    'clock.consequence.result': operationOfLawProbe({ result: 'approved' }),
    'clock.consequence.satisfiedBy': operationOfLawProbe({ satisfiedBy: 'decision' }),
    'clock.consequence.showsOutcomeAndAppeal': operationOfLawProbe({
      showsOutcomeAndAppeal: false,
    }),
    'clock.consequence.text': clockProbe(DECISION, (r) => ({
      ...r,
      consequence: { ...r.consequence, text: 'Changed' },
    })),
    'clock.extension.allowed': clockProbe(DECISION, (r) => ({
      ...r,
      extension: { allowed: true, by: 'town_renewal' },
    })),
    'clock.extension.note': clockProbe(DECISION, (r) =>
      r.extension.allowed ? r : { ...r, extension: { allowed: false, note: 'Changed note' } },
    ),
    'clock.extension.by': clockProbe('town.bp.expiration', (r) => ({
      ...r,
      extension: { allowed: true, by: 'applicant_consent' },
    })),
    'clock.relianceFloorMonths': clockProbe('nh.zba.exercise', (r) => ({
      ...r,
      relianceFloorMonths: 3,
    })),
    'clock.cancelledBy': clockProbe(DECISION, (r) => ({ ...r, cancelledBy: 'hearing_held' })),
    'clock.satisfiedByDecision': clockProbe(DECISION, (r) => ({
      ...r,
      satisfiedByDecision: true,
    })),
    'clock.satisfiedByInspection': clockProbe('town.bp.expiration', (r) => ({
      ...r,
      satisfiedByInspection: true,
    })),
    'clock.satisfiedByCompletion': clockProbe(DECISION, (r) => ({
      ...r,
      satisfiedByCompletion: true,
    })),
    'clock.onlyIfHearingScheduled': clockProbe(DECISION, (r) => ({
      ...r,
      onlyIfHearingScheduled: true,
    })),
    'clock.waivable': clockProbe(DECISION, (r) => ({ ...r, waivable: true })),
  }
  return probes
}
