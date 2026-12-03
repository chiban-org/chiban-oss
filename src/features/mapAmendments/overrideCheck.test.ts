import { describe, expect, it } from 'vitest'
import type { DecisionCondition } from '@/db/schema'
import {
  type ActionKind,
  actionProblem,
  classifyAction,
  type LegislativeActionInput,
} from '@/features/mapAmendments/overrideCheck'
import type {
  LegislativeResult,
  RecommendationResult,
} from '@/features/mapAmendments/recommendationTypes'
import type { CivilDate } from '@/types/civilDate'

const C1: DecisionCondition = { code: 'C1', text: 'Buffer the north line.', precedent: false }
const OVERRIDE: ActionKind = { override: true, tieAdoption: false, lapseAdoption: false }
const LAPSE: ActionKind = { override: false, tieAdoption: false, lapseAdoption: true }
const MATCHING: ActionKind = { override: false, tieAdoption: false, lapseAdoption: false }

const input: LegislativeActionInput = {
  applicationId: 'a1',
  votedOn: '2027-05-20' as CivilDate,
  result: 'adopted',
  path: 'commission_record',
  conditions: [],
  findings: 'The rezoning agrees with the plan.',
  planFinding: 'agrees_with_plan',
  votesYes: 4,
  votesNo: 1,
  bodySize: 7,
}

type Row = [
  Exclude<RecommendationResult, 'tie'>,
  DecisionCondition[],
  LegislativeResult,
  DecisionCondition[],
  boolean,
]

const ROWS: Row[] = [
  ['approve', [], 'adopted', [], false],
  ['approve_with_conditions', [C1], 'adopted_with_conditions', [C1], false],
  ['approve_with_conditions', [C1], 'adopted', [], true],
  ['approve_with_conditions', [C1], 'adopted_with_conditions', [{ ...C1, text: 'Changed.' }], true],
  ['approve_with_conditions', [C1], 'adopted_with_conditions', [{ ...C1, precedent: true }], true],
  ['approve', [], 'adopted_with_conditions', [C1], true],
  ['approve', [], 'denied', [], true],
  ['disapprove', [], 'denied', [], false],
  ['disapprove', [], 'adopted', [], true],
]

describe('the override rules', () => {
  it.each(ROWS)('%s %j then %s %j is an override: %s', (rec, recC, act, actC, expected) =>
    expect(
      classifyAction(
        { result: rec, noneReason: null, conditions: recC },
        { result: act, conditions: actC },
      ).override,
    ).toBe(expected))

  it('compares conditions by code, trimmed text and precedent, in any order', () => {
    const C2 = { code: 'C2', text: 'Plant a hedge.', precedent: false }
    expect(
      classifyAction(
        { result: 'approve_with_conditions', noneReason: null, conditions: [C1, C2] },
        { result: 'adopted_with_conditions', conditions: [C2, { ...C1, text: ` ${C1.text} ` }] },
      ).override,
    ).toBe(false)
  })

  it('calls adoption after an unbroken tie a tie adoption', () =>
    expect(
      classifyAction(
        { result: 'none', noneReason: 'tie_unbroken', conditions: [] },
        { result: 'adopted', conditions: [] },
      ),
    ).toEqual({ override: false, tieAdoption: true, lapseAdoption: false }))

  it('calls adoption after a lapse a lapse adoption', () =>
    expect(
      classifyAction(
        { result: 'none', noneReason: 'lapsed', conditions: [] },
        { result: 'adopted', conditions: [] },
      ),
    ).toEqual({ override: false, tieAdoption: false, lapseAdoption: true }))

  it('needs four of seven for an override', () => {
    expect(actionProblem(OVERRIDE, { ...input, votesYes: 3, votesNo: 2, bodySize: 7 })).toBe(
      'majority_of_entire_body_required',
    )
    expect(actionProblem(OVERRIDE, { ...input, votesYes: 4, votesNo: 1, bodySize: 7 })).toBeNull()
  })

  it('needs findings for an override', () =>
    expect(actionProblem(OVERRIDE, { ...input, findings: '' })).toBe('findings_required'))

  it('needs a plan finding for an adopting override', () =>
    expect(actionProblem(OVERRIDE, { ...input, planFinding: null })).toBe('plan_finding_required'))

  it('refuses an override recorded as adopting the recommendation', () =>
    expect(actionProblem(OVERRIDE, { ...input, path: 'adopted_recommendation' })).toBe(
      'path_inconsistent',
    ))

  it('lets a lapse adoption pass on a simple majority with findings', () =>
    expect(actionProblem(LAPSE, { ...input, votesYes: 3, votesNo: 2, bodySize: 7 })).toBeNull())

  it('refuses a matching adoption the council voted down', () =>
    expect(actionProblem(MATCHING, { ...input, votesYes: 0, votesNo: 7, bodySize: 7 })).toBe(
      'motion_failed',
    ))

  it('refuses a lapse adoption that did not carry', () =>
    expect(actionProblem(LAPSE, { ...input, votesYes: 3, votesNo: 3, bodySize: 7 })).toBe(
      'motion_failed',
    ))

  it('needs findings when the council adopts the recommendation after its own hearing', () =>
    expect(
      actionProblem(MATCHING, { ...input, path: 'own_hearing', findings: '', planFinding: null }),
    ).toBe('findings_required'))

  it('lets the council adopt the recommendation without a hearing and without findings', () =>
    expect(
      actionProblem(MATCHING, { ...input, path: 'adopted_recommendation', findings: '' }),
    ).toBeNull())

  it('refuses votes that do not fit the body', () =>
    expect(actionProblem(OVERRIDE, { ...input, votesYes: 6, votesNo: 2, bodySize: 7 })).toBe(
      'votes_inconsistent',
    ))

  it('refuses conditions that do not match the result', () =>
    expect(actionProblem(OVERRIDE, { ...input, conditions: [C1] })).toBe('conditions_mismatch'))
})
