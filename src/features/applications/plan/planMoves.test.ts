import { describe, expect, it } from 'vitest'
import type { GateResult } from '@/features/gates/evaluateGates'
import type { BlockedMove } from '@/features/lifecycle/blockedMoves'
import type { ApplicationStatus } from '@/features/lifecycle/caseStatus'
import type { AvailableMove } from '@/features/lifecycle/runner/types'
import { XX_DIRECT_ISSUE_SWITCH, XX_PERMIT_LIFECYCLE } from '@/test/packs/xx/permitLifecycle'
import type { CivilDate } from '@/types/civilDate'
import type { NowStep } from '../workPlanTypes'
import { workSentence } from '../workSentence'
import { planMoves } from './planMoves'
import { planPath } from './planPath'
import { planSentence } from './planSentence'

const DECIDE: AvailableMove = {
  transitionKey: 'decide',
  label: 'Decide',
  stepType: 'staff_action',
  outcomes: ['approved', 'approved_with_conditions', 'denied'],
  fields: [],
  dateKey: 'decided_on',
  earliestOn: null,
  latestOn: '2027-03-10' as CivilDate,
  conditional: false,
}

const REVIEWS_BLOCKED: GateResult = {
  key: 'reviews.signed_off',
  label: 'Assigned reviews signed off',
  citation: null,
  kind: 'administrative',
  outcome: { status: 'blocked', reason: 'No reviewer is assigned.' },
  override: null,
  effective: 'blocked',
}

const UNDER_REVIEW_STATUS: ApplicationStatus = {
  label: 'Under review',
  portalLabel: 'Under review',
  category: 'open',
  terminal: false,
  core: 'under_review',
}

const NOW: NowStep = {
  key: 'decide',
  task: 'Record the decision',
  actor: 'town',
  note: null,
  action: null,
  secondary: [],
  warnings: [],
}

const WORK_SENTENCE_UNDER_REVIEW = workSentence({ state: 'under_review', clocks: [] }, NOW, {
  board: null,
  responsible: null,
})

describe('the path of a permit lifecycle', () => {
  it('walks a permit from review to closing', () =>
    expect(
      planPath(XX_PERMIT_LIFECYCLE, 'under_review', { switches: {}, optionalStatesOff: [] }),
    ).toEqual(['under_review', 'decided', 'issued', 'closed']))
  it('walks a submitted permit through the review', () =>
    expect(
      planPath(XX_PERMIT_LIFECYCLE, 'submitted', { switches: {}, optionalStatesOff: [] }),
    ).toEqual(['submitted', 'under_review', 'decided', 'issued', 'closed']))
  it('skips review when the town issues at the counter', () =>
    expect(
      planPath(XX_PERMIT_LIFECYCLE, 'submitted', {
        switches: { [XX_DIRECT_ISSUE_SWITCH]: true },
        optionalStatesOff: [],
      }),
    ).toEqual(['submitted', 'issued', 'closed']))
  it('goes from a suspended permit to closing', () =>
    expect(
      planPath(XX_PERMIT_LIFECYCLE, 'suspended', { switches: {}, optionalStatesOff: [] }),
    ).toEqual(['suspended', 'closed']))
  it('stays put at a closed state', () =>
    expect(
      planPath(XX_PERMIT_LIFECYCLE, 'closed', { switches: {}, optionalStatesOff: [] }),
    ).toEqual(['closed']))
})

describe('the moves of the next step', () => {
  it('lists the decision as the next move with its gate', () => {
    const plan = planMoves({
      available: [DECIDE],
      blocked: [],
      gates: new Map([['decide', [REVIEWS_BLOCKED]]]),
    })
    expect(plan.map((r) => [r.action, r.done])).toEqual([
      [{ kind: 'move', transitionKey: 'decide' }, false],
    ])
  })
  it('carries what blocks the move in its detail', () => {
    const blocked: BlockedMove[] = [
      { transitionKey: 'decide', label: 'Decide', reasons: ['Wait.'], settingOff: false },
    ]
    const [row] = planMoves({
      available: [DECIDE],
      blocked,
      gates: new Map([['decide', [REVIEWS_BLOCKED]]]),
    })
    expect(row?.detail).toBe('Wait. No reviewer is assigned.')
  })
})

describe('the sentence of a pinned case', () => {
  it('says what to do next in the old words', () =>
    expect(planSentence(UNDER_REVIEW_STATUS, NOW)).toBe(WORK_SENTENCE_UNDER_REVIEW))
  it('names the outcome of a closed case', () =>
    expect(
      planSentence(
        { ...UNDER_REVIEW_STATUS, label: 'Denied', category: 'closed_denied', terminal: true },
        null,
      ),
    ).toBe('This application was denied.'))
})
