import { describe, expect, it } from 'vitest'
import { type PlanView, planWork, type WorkPlanExtras } from './workPlan'
import type { PlanBoard } from './workPlanTypes'

const COMMISSION: PlanBoard = {
  boardKind: 'planning_board',
  acceptance: 'staff',
  boardName: 'Riverside Commission',
  missingBoard: null,
  acceptanceMeetingId: null,
  acceptanceDate: null,
  acceptanceText: null,
  meetings: [],
  today: '2026-11-06',
}

const REVIEWING = {
  state: 'under_review',
  isBuildingPermit: false,
  classification: 'map_amendment',
  completedDate: new Date('2026-10-01'),
  nextTransitions: ['decided'],
  allowedMoves: ['decided'],
  gates: [],
  gatesAhead: [],
  allowsDirectIssue: false,
  clocks: [],
  regionalImpact: { applies: false, answer: null, notices: [] },
} as unknown as PlanView

function extras(legislative: WorkPlanExtras['legislative']): WorkPlanExtras {
  return { reviewers: 0, abilities: new Set(), responsible: null, legislative }
}

describe('a map amendment once the commission stage is finished', () => {
  it('waits on the legislative body by its own name and asks for its final action', () => {
    const plan = planWork(
      REVIEWING,
      COMMISSION,
      extras({ boardName: 'Metro Assembly', transmitted: true }),
    )
    expect(plan.now).toMatchObject({
      key: 'legislative.action',
      task: 'Record the final action of the Metro Assembly',
      actor: 'board',
      action: null,
    })
    expect(plan.sentence).toBe(
      'Waiting on: Metro Assembly. Record the final action of the Metro Assembly.',
    )
  })

  it('asks town staff to send the recommendation first when it has not been sent', () => {
    const plan = planWork(
      REVIEWING,
      COMMISSION,
      extras({ boardName: 'Metro Assembly', transmitted: false }),
    )
    expect(plan.now).toMatchObject({
      key: 'legislative.transmittal',
      task: 'Send the recommendation to the Metro Assembly',
      actor: 'town',
      action: null,
    })
    expect(plan.sentence).toBe('Waiting on: Town. Send the recommendation to the Metro Assembly.')
  })

  it('waits for a review request or for the recommendation to become final, naming the date', () => {
    const plan = planWork(
      REVIEWING,
      COMMISSION,
      extras({
        boardName: 'Metro Assembly',
        transmitted: false,
        awaitingReview:
          'The recommendation becomes final unless review is asked for by May 25, 2027.',
      }),
    )
    expect(plan.now).toMatchObject({
      key: 'legislative.review_request',
      task: 'Wait for a review request or for the recommendation to become final',
      actor: 'town',
      action: null,
    })
    expect(plan.now?.note).toContain('May 25, 2027')
    expect(plan.now?.note).toContain(
      'Use the map amendment section below to record a review request.',
    )
    expect(plan.now?.key).not.toBe('board.hearing')
  })

  it('keeps the commission hearing step while the commission stage is open', () => {
    const plan = planWork(REVIEWING, COMMISSION, extras(null))
    expect(plan.now).toMatchObject({
      key: 'board.hearing',
      task: 'Hold the hearing and record the decision',
    })
    expect(plan.sentence).toContain('Waiting on: Riverside Commission.')
  })

  it('keeps the commission hearing step when no legislative facts are given', () => {
    const plan = planWork(REVIEWING, COMMISSION, {
      reviewers: 0,
      abilities: new Set(),
      responsible: null,
    })
    expect(plan.now?.key).toBe('board.hearing')
  })
})
