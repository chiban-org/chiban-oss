import { describe, expect, it } from 'vitest'
import { bodyVoteDenominator } from './bodyVoteDenominator'
import { classifyAgainst, type PriorVote, votingProblem } from './bodyVoteRules'
import { requiredVotes } from './bodyVoteThresholds'
import type { StepAction } from './params'

const never = () => false
const NO_OVERRIDE = { override: false, tieAdoption: false, lapseAdoption: false }
const OUTCOMES = ['approved', 'denied']

const UNANIMOUS: StepAction = {
  type: 'body_vote',
  outcomes: OUTCOMES,
  thresholds: [{ votes: 'unanimous_of_present' }],
}

const NO_MAJORITY: StepAction = {
  type: 'body_vote',
  outcomes: OUTCOMES,
  noMajority: true,
  bodySize: true,
  thresholds: [{ votes: 'majority_of_entire_body' }],
}

function ballot(counts: { for: number; against: number; abstain: number }, outcome = 'approved') {
  return {
    outcome,
    voted_on: '2027-04-14',
    motion: 'Move to approve.',
    votes_for: counts.for,
    votes_against: counts.against,
    votes_abstain: counts.abstain,
    votes_recused: 0,
    body_size: 7,
  }
}

describe('vote thresholds', () => {
  it.each([
    ['majority_plus_one_of_entire_body', 5],
    [{ fraction: [2, 3] }, 5],
    [{ fraction: [3, 4] }, 6],
    [{ count: 3 }, 3],
    [
      {
        bySize: [
          { size: 5, votes: 4 },
          { size: 7, votes: 5 },
        ],
      },
      5,
    ],
  ] as const)('needs the right count of seven for %j', (votes, n) =>
    expect(requiredVotes(votes, 7, 7)).toBe(n))

  it('reads the largest listed size below the board size', () =>
    expect(
      requiredVotes(
        {
          bySize: [
            { size: 5, votes: 4 },
            { size: 9, votes: 6 },
          ],
        },
        7,
        7,
      ),
    ).toBe(4))

  it('refuses a board size the table does not reach', () =>
    expect(requiredVotes({ bySize: [{ size: 9, votes: 6 }] }, 7, 7)).toBeNull())

  it('counts over eligible members with a floor', () => {
    const base = bodyVoteDenominator(
      { denominator: 'eligible', floor: 5 },
      { seats: 7, present: 7, disqualified: 0, recusedInVote: 3 },
    )
    expect(requiredVotes({ fraction: [3, 4] }, base, 7)).toBe(4)
  })

  it('needs every member present for unanimity', () => {
    expect(
      votingProblem(UNANIMOUS, ballot({ for: 5, against: 0, abstain: 0 }), NO_OVERRIDE, never),
    ).toBeNull()
    expect(
      votingProblem(UNANIMOUS, ballot({ for: 4, against: 0, abstain: 1 }), NO_OVERRIDE, never),
    ).toBe('unanimity_required')
  })

  it('refuses a counted threshold the votes do not meet', () => {
    const params: StepAction = {
      ...UNANIMOUS,
      bodySize: true,
      thresholds: [{ votes: { fraction: [3, 4] } }],
    }
    expect(
      votingProblem(params, ballot({ for: 5, against: 2, abstain: 0 }), NO_OVERRIDE, never),
    ).toBe('threshold_not_met')
    expect(
      votingProblem(params, ballot({ for: 6, against: 1, abstain: 0 }), NO_OVERRIDE, never),
    ).toBeNull()
  })

  it('refuses a board size no row of the table reaches', () => {
    const params: StepAction = {
      ...UNANIMOUS,
      bodySize: true,
      thresholds: [{ votes: { bySize: [{ size: 9, votes: 6 }] } }],
    }
    expect(
      votingProblem(params, ballot({ for: 7, against: 0, abstain: 0 }), NO_OVERRIDE, never),
    ).toBe('board_size_not_listed')
  })
})

describe('no majority', () => {
  it('records no majority when no outcome carries', () =>
    expect(
      votingProblem(
        NO_MAJORITY,
        ballot({ for: 3, against: 3, abstain: 1 }, 'no_majority'),
        NO_OVERRIDE,
        never,
      ),
    ).toBeNull())

  it('refuses no majority when another outcome carries', () =>
    expect(
      votingProblem(
        NO_MAJORITY,
        ballot({ for: 4, against: 3, abstain: 0 }, 'no_majority'),
        NO_OVERRIDE,
        never,
      ),
    ).toBe('votes_carry'))

  describe('against a recommendation', () => {
    const OVERRIDABLE: StepAction = {
      type: 'body_vote',
      outcomes: ['approved', 'approved_with_conditions', 'denied'],
      noMajority: true,
      bodySize: true,
      conditions: true,
      overrideAgainst: ['recommend'],
      thresholds: [
        { override: false, votes: { count: 4 } },
        { override: true, votes: { count: 5 } },
      ],
    }
    const noMajorityKind = (prior: PriorVote) =>
      classifyAgainst(prior, { outcome: 'no_majority', conditions: [] })

    it('refuses no majority when four votes adopt a recommended denial', () => {
      const prior: PriorVote = { outcome: 'denied', conditions: [], noneReason: null }
      expect(
        votingProblem(
          OVERRIDABLE,
          ballot({ for: 4, against: 3, abstain: 0 }, 'no_majority'),
          noMajorityKind(prior),
          never,
          0,
          prior,
        ),
      ).toBe('votes_carry')
    })

    it('refuses no majority when four votes adopt a recommended approval with its conditions', () => {
      const prior: PriorVote = {
        outcome: 'approved_with_conditions',
        conditions: [{ code: 'C1', text: 'Screen the parking.', precedent: false }],
        noneReason: null,
      }
      expect(
        votingProblem(
          OVERRIDABLE,
          ballot({ for: 4, against: 3, abstain: 0 }, 'no_majority'),
          noMajorityKind(prior),
          never,
          0,
          prior,
        ),
      ).toBe('votes_carry')
    })

    it('records no majority when four votes fall short of an override', () => {
      const prior: PriorVote = { outcome: 'approved', conditions: [], noneReason: null }
      expect(
        votingProblem(
          { ...OVERRIDABLE, outcomes: ['approved', 'denied'], conditions: undefined },
          ballot({ for: 3, against: 4, abstain: 0 }, 'no_majority'),
          noMajorityKind(prior),
          never,
          0,
          prior,
        ),
      ).toBeNull()
    })
  })
})
