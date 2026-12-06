import { describe, expect, it } from 'vitest'
import type { DecisionCondition } from '@/db/schema'
import { parseConditions } from '@/features/decisions/formParsing'
import type { OnlyWhen } from '@/features/packs/schema/factConditions'
import { classifyAgainst, conditionsOf, votingProblem } from './bodyVoteRules'
import type { StepAction } from './params'

const C1: DecisionCondition = { code: 'c1', text: 'Plant trees.', precedent: false }
const never = () => false
const lapsed = (_when: OnlyWhen) => true
const NONE = { override: false, tieAdoption: false, lapseAdoption: false }
const MATCHING = NONE
const OVERRIDE = { ...NONE, override: true }
const LAPSE = { ...NONE, lapseAdoption: true }

const FORBIDS = ['adopted_recommendation']
const APPROVING = ['approved', 'approved_with_conditions']

const KY_FINAL: StepAction = {
  type: 'body_vote',
  outcomes: ['approved', 'approved_with_conditions', 'denied'],
  findings: true,
  conditions: true,
  bodySize: true,
  overrideAgainst: ['recommend'],
  basis: {
    choices: [
      { value: 'own_hearing', label: 'Own hearing' },
      { value: 'adopted_recommendation', label: 'Adopted the recommendation' },
      { value: 'commission_record', label: 'The commission record' },
    ],
    heldHearingChoice: 'own_hearing',
    recommendationChoice: 'adopted_recommendation',
  },
  thresholds: [
    {
      override: true,
      outcomes: APPROVING,
      votes: 'majority_of_entire_body',
      requires: ['findings', 'plan_finding'],
      forbidsBasis: FORBIDS,
    },
    {
      override: true,
      outcomes: ['denied'],
      votes: 'majority_of_entire_body',
      requires: ['findings'],
      forbidsBasis: FORBIDS,
    },
    {
      override: false,
      outcomes: APPROVING,
      when: { fact: 'event', event: 'forwarded', occurred: true },
      votes: 'majority_of_those_voting',
      requires: ['findings', 'plan_finding'],
      forbidsBasis: FORBIDS,
    },
    {
      override: false,
      basis: ['own_hearing'],
      outcomes: APPROVING,
      votes: 'majority_of_those_voting',
      requires: ['findings', 'plan_finding'],
    },
    {
      override: false,
      basis: ['own_hearing'],
      outcomes: ['denied'],
      votes: 'majority_of_those_voting',
      requires: ['findings'],
    },
    {
      override: false,
      basis: ['adopted_recommendation', 'commission_record'],
      votes: 'majority_of_those_voting',
    },
  ],
}

const KY_TIE: StepAction = { type: 'body_vote', outcomes: ['tie'], bodySize: true }

function vote(patch: Record<string, unknown>): Record<string, unknown> {
  return {
    outcome: 'approved',
    voted_on: '2027-04-14',
    motion: 'Move to approve.',
    votes_for: 5,
    votes_against: 1,
    votes_abstain: 0,
    votes_recused: 0,
    findings: 'F',
    plan_finding: 'agrees_with_plan',
    basis: 'commission_record',
    body_size: 7,
    ...patch,
  }
}

describe('classifyAgainst', () => {
  it.each([
    ['approved', [], 'approved', [], false],
    ['approved_with_conditions', [C1], 'approved_with_conditions', [C1], false],
    ['approved_with_conditions', [C1], 'approved', [], true],
    [
      'approved_with_conditions',
      [C1],
      'approved_with_conditions',
      [{ ...C1, text: 'Changed.' }],
      true,
    ],
    [
      'approved_with_conditions',
      [C1],
      'approved_with_conditions',
      [{ ...C1, precedent: true }],
      true,
    ],
    ['approved', [], 'approved_with_conditions', [C1], true],
    ['approved', [], 'denied', [], true],
    ['denied', [], 'denied', [], false],
    ['denied', [], 'approved', [], true],
  ])('%s %j then %s %j is an override: %s', (prior, priorC, outcome, moveC, expected) =>
    expect(
      classifyAgainst(
        { outcome: prior, conditions: priorC, noneReason: null },
        { outcome, conditions: moveC },
      ).override,
    ).toBe(expected))

  it('calls adoption after an unbroken tie a tie adoption', () =>
    expect(
      classifyAgainst(
        { outcome: 'none', conditions: [], noneReason: 'tie_unbroken' },
        { outcome: 'approved', conditions: [] },
      ),
    ).toEqual({ override: false, tieAdoption: true, lapseAdoption: false }))

  it('calls adoption after a lapse a lapse adoption', () =>
    expect(
      classifyAgainst(
        { outcome: 'none', conditions: [], noneReason: 'lapsed' },
        { outcome: 'approved', conditions: [] },
      ),
    ).toEqual({ override: false, tieAdoption: false, lapseAdoption: true }))

  it('compares conditions by code, trimmed text and precedent, in any order', () => {
    const C2 = { code: 'C2', text: 'Plant a hedge.', precedent: false }
    expect(
      classifyAgainst(
        { outcome: 'approved_with_conditions', conditions: [C1, C2], noneReason: null },
        {
          outcome: 'approved_with_conditions',
          conditions: [C2, { ...C1, text: ` ${C1.text} ` }],
        },
      ).override,
    ).toBe(false)
  })

  it('reads conditions as one per line', () =>
    expect(conditionsOf('A.\n\n B.')).toEqual([
      { code: 'C1', text: 'A.', precedent: false },
      { code: 'C2', text: 'B.', precedent: false },
    ]))

  it('keeps the before-issuance flag the form parser sets', () => {
    const raw = 'Before issuance: Survey filed.\nBuffer planted.'
    expect(conditionsOf(raw)).toEqual(parseConditions(raw))
    expect(conditionsOf(raw)).toEqual([
      { code: 'C1', text: 'Survey filed.', precedent: true },
      { code: 'C2', text: 'Buffer planted.', precedent: false },
    ])
  })
})

describe('votingProblem', () => {
  it('needs four of seven for an override', () => {
    expect(votingProblem(KY_FINAL, vote({ votes_for: 3, votes_against: 2 }), OVERRIDE, never)).toBe(
      'majority_of_entire_body_required',
    )
    expect(
      votingProblem(KY_FINAL, vote({ votes_for: 4, votes_against: 1 }), OVERRIDE, never),
    ).toBeNull()
  })

  it('needs findings for an override', () =>
    expect(votingProblem(KY_FINAL, vote({ findings: '' }), OVERRIDE, never)).toBe(
      'findings_required',
    ))

  it('needs a plan finding for an adopting override', () =>
    expect(votingProblem(KY_FINAL, vote({ plan_finding: '' }), OVERRIDE, never)).toBe(
      'field_required:plan_finding',
    ))

  it('refuses a lapse adoption that did not carry', () =>
    expect(votingProblem(KY_FINAL, vote({ votes_for: 1, votes_against: 3 }), LAPSE, lapsed)).toBe(
      'motion_failed',
    ))

  it('needs findings when the council adopts the recommendation after its own hearing', () =>
    expect(
      votingProblem(KY_FINAL, vote({ basis: 'own_hearing', findings: '' }), MATCHING, never),
    ).toBe('findings_required'))

  it('lets the council adopt the recommendation without a hearing and without findings', () =>
    expect(
      votingProblem(
        KY_FINAL,
        vote({ basis: 'adopted_recommendation', findings: '' }),
        MATCHING,
        never,
      ),
    ).toBeNull())

  it('refuses an override recorded as adopting the recommendation', () =>
    expect(
      votingProblem(KY_FINAL, vote({ basis: 'adopted_recommendation' }), OVERRIDE, never),
    ).toBe('basis_inconsistent'))

  it('lets a lapse adoption pass on a simple majority with findings', () =>
    expect(
      votingProblem(KY_FINAL, vote({ votes_for: 3, votes_against: 2 }), LAPSE, lapsed),
    ).toBeNull())

  it('needs the plan finding on a lapse adoption', () =>
    expect(votingProblem(KY_FINAL, vote({ plan_finding: '' }), LAPSE, lapsed)).toBe(
      'field_required:plan_finding',
    ))

  it('refuses a tie with untied votes', () =>
    expect(
      votingProblem(KY_TIE, vote({ outcome: 'tie', votes_for: 4, votes_against: 2 }), NONE, never),
    ).toBe('votes_not_tied'))

  it('refuses a tied vote that is not recorded as a tie', () =>
    expect(votingProblem(KY_FINAL, vote({ votes_for: 3, votes_against: 3 }), MATCHING, never)).toBe(
      'votes_tied',
    ))

  it('refuses a vote that lost', () =>
    expect(votingProblem(KY_FINAL, vote({ votes_for: 1, votes_against: 3 }), MATCHING, never)).toBe(
      'motion_failed',
    ))

  it('refuses votes that do not fit the body', () =>
    expect(votingProblem(KY_FINAL, vote({ votes_for: 5, votes_against: 3 }), MATCHING, never)).toBe(
      'votes_inconsistent',
    ))

  it('refuses conditions on an unconditioned approval', () =>
    expect(votingProblem(KY_FINAL, vote({ conditions: 'Plant trees.' }), MATCHING, never)).toBe(
      'conditions_mismatch',
    ))
})

describe('an eligible-voter count without a body size', () => {
  const ELIGIBLE: StepAction = {
    type: 'body_vote',
    outcomes: ['approved', 'denied'],
    denominator: 'eligible',
    thresholds: [{ votes: 'majority_of_entire_body' }],
  }

  it('refuses the ballots it cannot count against the body', () =>
    expect(
      votingProblem(
        ELIGIBLE,
        vote({ votes_for: 40, votes_against: 1, body_size: undefined }),
        NONE,
        never,
      ),
    ).toBe('votes_inconsistent'))
})
