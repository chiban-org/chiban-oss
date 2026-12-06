import { describe, expect, it } from 'vitest'
import { caseLabel } from '@/features/lifecycle/caseRef'
import { STEP_PARAMS, STEP_TYPE_KEYS, stepOutcomes } from './params'
import { STEP_PAYLOAD_KEYS } from './payloads'

describe('an uncounted vote', () => {
  const uncounted = { type: 'body_vote', outcomes: ['accepted'], uncounted: true }

  it('is accepted alone', () => {
    expect(STEP_PARAMS.body_vote.safeParse(uncounted).success).toBe(true)
  })

  it('refuses every param that reads a count', () => {
    for (const extra of [{ bodySize: true }, { denominator: 'present' }, { floor: 2 }]) {
      expect(STEP_PARAMS.body_vote.safeParse({ ...uncounted, ...extra }).success).toBe(false)
    }
  })
})

describe('step params', () => {
  it('accepts each step type with its params', () => {
    expect(
      STEP_PARAMS.body_vote.safeParse({
        type: 'body_vote',
        outcomes: ['grant', 'deny'],
        findings: true,
      }).success,
    ).toBe(true)
    expect(
      STEP_PARAMS.review_request.safeParse({ type: 'review_request', clock: 'xx.sr.decision' })
        .success,
    ).toBe(true)
    expect(STEP_PARAMS.hearing.safeParse({ type: 'hearing' }).success).toBe(true)
  })

  it('refuses unknown params, empty and duplicate outcomes', () => {
    expect(STEP_PARAMS.hearing.safeParse({ type: 'hearing', outcomes: ['held'] }).success).toBe(
      false,
    )
    expect(STEP_PARAMS.body_vote.safeParse({ type: 'body_vote', outcomes: [] }).success).toBe(false)
    expect(
      STEP_PARAMS.court_ruling.safeParse({ type: 'court_ruling', outcomes: ['upheld', 'upheld'] })
        .success,
    ).toBe(false)
  })

  it('lists outcomes per step type', () => {
    expect(stepOutcomes({ type: 'body_vote', outcomes: ['grant', 'deny'] })).toEqual([
      'grant',
      'deny',
    ])
    expect(stepOutcomes({ type: 'staff_action' })).toBeNull()
    expect(stepOutcomes({ type: 'staff_action', outcomes: ['grant'] })).toEqual(['grant'])
    expect(stepOutcomes({ type: 'service', methods: ['hand'] })).toBeNull()
  })

  it('labels a case', () =>
    expect(caseLabel({ kind: 'application', id: 'a1' })).toBe('application:a1'))

  it('freezes the payload keys of every step type', () => {
    expect(Object.keys(STEP_PAYLOAD_KEYS).sort()).toEqual([...STEP_TYPE_KEYS].sort())
    expect(STEP_PAYLOAD_KEYS.review_request).toEqual([
      'requested_on',
      'requested_by',
      'requester_name',
      'status',
      'document_id',
      'note',
      'decided_on',
    ])
    expect(STEP_PAYLOAD_KEYS.body_vote).toEqual([
      'outcome',
      'voted_on',
      'motion',
      'votes_for',
      'votes_against',
      'votes_abstain',
      'votes_recused',
      'findings',
      'conditions',
      'hearing_id',
      'meeting_id',
      'body_size',
      'basis',
      'legislative_hearing_id',
      'vote_override',
      'vote_tie_adoption',
      'vote_late',
    ])
    expect(STEP_PARAMS.completeness.safeParse({ type: 'completeness' }).success).toBe(true)
  })
})
