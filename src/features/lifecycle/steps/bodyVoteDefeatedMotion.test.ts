import { describe, expect, it } from 'vitest'
import { votingProblem } from './bodyVoteRules'
import { STEP_PARAMS, type StepAction } from './params'

const never = () => false
const NONE = { override: false, tieAdoption: false, lapseAdoption: false }
const OUTCOMES = ['approved', 'approved_with_conditions', 'denied']

const BOARD: StepAction = {
  type: 'body_vote',
  outcomes: OUTCOMES,
  defeatedMotionOutcomes: ['denied'],
}

const ENTIRE_BODY: StepAction = {
  ...BOARD,
  bodySize: true,
  thresholds: [{ votes: 'majority_of_entire_body' }],
}

function tally(outcome: string, votesFor: number, against: number): Record<string, unknown> {
  return { outcome, votes_for: votesFor, votes_against: against, votes_abstain: 0, body_size: 5 }
}

describe('a vote whose defeated motion records an outcome', () => {
  it('records the denial a defeated motion to approve leaves', () =>
    expect(votingProblem(BOARD, tally('denied', 1, 2), NONE, never)).toBeNull())

  it('records the denial a tied motion to approve leaves', () =>
    expect(votingProblem(BOARD, tally('denied', 2, 2), NONE, never)).toBeNull())

  it('still records a denial on a motion to deny that carried', () =>
    expect(votingProblem(BOARD, tally('denied', 3, 1), NONE, never)).toBeNull())

  it('still refuses an approval on a motion that lost', () =>
    expect(votingProblem(BOARD, tally('approved', 1, 2), NONE, never)).toBe('motion_failed'))

  it('applies no threshold to a defeated motion', () =>
    expect(votingProblem(ENTIRE_BODY, tally('denied', 1, 2), NONE, never)).toBeNull())

  it('keeps the threshold on a motion to deny that carried', () =>
    expect(votingProblem(ENTIRE_BODY, tally('denied', 2, 1), NONE, never)).toBe(
      'majority_of_entire_body_required',
    ))

  it('keeps the body size check on a defeated motion', () =>
    expect(votingProblem(ENTIRE_BODY, tally('denied', 2, 4), NONE, never)).toBe(
      'votes_inconsistent',
    ))
})

describe('the defeated motion param', () => {
  it('is accepted when it names declared outcomes', () =>
    expect(STEP_PARAMS.body_vote.safeParse(BOARD).success).toBe(true))

  it('refuses an outcome the vote does not declare', () =>
    expect(
      STEP_PARAMS.body_vote.safeParse({ ...BOARD, defeatedMotionOutcomes: ['tabled'] }).success,
    ).toBe(false))

  it('refuses an uncounted vote', () =>
    expect(
      STEP_PARAMS.body_vote.safeParse({
        type: 'body_vote',
        outcomes: ['accepted', 'denied'],
        uncounted: true,
        defeatedMotionOutcomes: ['denied'],
      }).success,
    ).toBe(false))
})
