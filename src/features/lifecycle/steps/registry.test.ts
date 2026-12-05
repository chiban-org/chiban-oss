import { describe, expect, it } from 'vitest'
import { BODY_VOTE, COURT_RULING, INSPECTION_RESULT } from './decisionSteps'
import { STEP_PARAMS, STEP_TYPE_KEYS } from './params'
import { STEP_PAYLOAD_KEYS } from './payloads'
import { STEP_TYPES } from './registry'
import { FULL_PARAMS, payloadKeysOf } from './stepTestSupport'

const vote = {
  outcome: 'grant',
  voted_on: '2027-02-10',
  motion: 'Grant the site plan',
  votes_for: 4,
  votes_against: 1,
  votes_abstain: 0,
  votes_recused: 0,
}

describe('step registry', () => {
  it('records a vote and requires findings when the params ask', () => {
    const plain = BODY_VOTE.payloadSchema({ type: 'body_vote', outcomes: ['grant', 'deny'] })
    expect(plain.safeParse(vote).success).toBe(true)
    expect(
      BODY_VOTE.payloadSchema({
        type: 'body_vote',
        outcomes: ['grant', 'deny'],
        findings: true,
      }).safeParse(vote).success,
    ).toBe(false)
    expect(plain.safeParse({ ...vote, votes_for: -1 }).success).toBe(false)
  })

  it('has a definition for every step type key', () =>
    expect(Object.keys(STEP_TYPES).sort()).toEqual([...STEP_TYPE_KEYS].sort()))

  it('returns the params outcomes', () =>
    expect(
      STEP_TYPES.court_ruling.outcomes({ type: 'court_ruling', outcomes: ['upheld', 'reversed'] }),
    ).toEqual(['upheld', 'reversed']))

  it('parses params with the contract schema', () => {
    for (const key of STEP_TYPE_KEYS) expect(STEP_TYPES[key].paramsSchema).toBe(STEP_PARAMS[key])
  })

  it('accepts exactly the frozen keys for each decision step type', () => {
    expect(payloadKeysOf(BODY_VOTE, FULL_PARAMS.body_vote)).toEqual(STEP_PAYLOAD_KEYS.body_vote)
    expect(payloadKeysOf(COURT_RULING, FULL_PARAMS.court_ruling)).toEqual(
      STEP_PAYLOAD_KEYS.court_ruling,
    )
    expect(payloadKeysOf(INSPECTION_RESULT, FULL_PARAMS.inspection_result)).toEqual(
      STEP_PAYLOAD_KEYS.inspection_result,
    )
    expect(
      BODY_VOTE.payloadSchema({ type: 'body_vote', outcomes: ['grant'] }).safeParse({
        ...vote,
        votes: { for: 4 },
      }).success,
    ).toBe(false)
  })

  it('refuses an outcome the params do not list', () =>
    expect(
      COURT_RULING.payloadSchema({ type: 'court_ruling', outcomes: ['upheld'] }).safeParse({
        outcome: 'reversed',
        ruled_on: '2027-03-01',
        court: 'Superior Court',
      }).success,
    ).toBe(false))

  it('renders the vote form', () =>
    expect(
      BODY_VOTE.fields({ type: 'body_vote', outcomes: ['grant', 'deny'], findings: true }).map(
        (f) => f.key,
      ),
    ).toEqual([
      'outcome',
      'voted_on',
      'motion',
      'votes_for',
      'votes_against',
      'votes_abstain',
      'votes_recused',
      'findings',
    ]))
})
