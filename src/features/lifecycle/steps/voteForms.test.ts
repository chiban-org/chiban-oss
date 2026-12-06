import { describe, expect, it } from 'vitest'
import { XX_FINAL_ACTION } from '@/test/packs/xx/mapAmendmentVote'
import { payloadOf } from '../panel/movePayload'
import { BODY_VOTE } from './decisionSteps'
import type { StepAction } from './params'

const params = XX_FINAL_ACTION as unknown as StepAction
const hearingId = '7b0f6f4a-3c1e-4d6b-9a52-0d5c1e2f3a44'
const vote = {
  outcome: 'approved',
  voted_on: '2027-05-20',
  motion: 'Approve',
  votes_for: '4',
  votes_against: '1',
  votes_abstain: '0',
  votes_recused: '0',
  body_size: '5',
  plan_finding: 'agrees_with_plan',
}

function submitted(values: Record<string, unknown>) {
  return BODY_VOTE.payloadSchema(params).safeParse(payloadOf(BODY_VOTE.fields(params), values))
}

describe('the council vote form', () => {
  it('offers the hearing field of the own-hearing basis', () => {
    expect(BODY_VOTE.fields(params).map((f) => f.key)).toContain('legislative_hearing_id')
  })

  it('keeps the hearing of an own-hearing vote', () => {
    const parsed = submitted({
      ...vote,
      basis: 'own_hearing',
      legislative_hearing_id: hearingId,
      findings: 'Heard.',
    })
    expect(parsed.success && parsed.data).toMatchObject({ legislative_hearing_id: hearingId })
  })

  it('accepts a matching adoption with the findings left empty', () => {
    expect(submitted({ ...vote, basis: 'adopted_recommendation', findings: '' }).success).toBe(true)
  })

  it('does not mark the findings required where thresholds decide', () => {
    const findings = BODY_VOTE.fields(params).find((f) => f.key === 'findings')
    expect(findings?.required).toBe(false)
  })
})

describe('an uncounted vote form', () => {
  const uncounted = { type: 'body_vote', outcomes: ['accepted'], uncounted: true } as StepAction
  const entries = { outcome: 'accepted', voted_on: '2027-05-20', motion: 'Accept the application.' }

  it('asks for no counts', () => {
    expect(BODY_VOTE.fields(uncounted).map((f) => f.key)).toEqual(['outcome', 'voted_on', 'motion'])
  })

  it('passes on the recorded result alone', () => {
    const parsed = BODY_VOTE.payloadSchema(uncounted).safeParse(entries)
    expect(parsed.success && parsed.data).toEqual(entries)
  })
})
