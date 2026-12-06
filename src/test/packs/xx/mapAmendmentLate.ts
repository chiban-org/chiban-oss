import type { FactCondition, LifecycleTransition } from '@/features/packs/schema'
import {
  XX_MA_COURT_LINK,
  XX_MA_EVENTS,
  XX_MA_LEGISLATIVE,
  XX_MA_REVIEW_WINDOW,
} from './mapAmendmentKeys'
import {
  ACTED_ON_TIME,
  REQUESTABLE,
  XX_FINAL_PUBLIC_TEXT,
  XX_MA_CITATION,
  XX_MA_FINAL_TO,
  XX_MA_RESUBMISSION_BAR,
  XX_MA_REVIEW_ACTION,
  XX_REVIEW_LETTER,
} from './mapAmendmentMoves'
import { XX_FINAL_ACTION } from './mapAmendmentVote'

const cited = { citation: XX_MA_CITATION }
const FIRED = ['final_by_law', 'denied_by_law']
const BEFORE_FINAL = ['awaiting_legislative_body', 'with_legislative_body']
const REVERSE = { type: 'reverse_fees', stage: 'at_approval', leaving: ['decided'] } as const
const BY_LAW_TO = {
  approved: 'final_by_law',
  approved_with_conditions: 'final_by_law',
  denied: 'denied_by_law',
}
const BY_LAW_ACTION = {
  type: 'staff_action',
  outcomes: ['approved', 'approved_with_conditions', 'denied'],
} as const
const BY_LAW_LABELS = {
  approved: 'Approved',
  approved_with_conditions: 'Approved with conditions',
  denied: 'Disapproved',
}
const BY_LAW_PUBLIC = { '*': 'The recommendation became final by operation of law on {on}.' }

function noPetitionAgainst(transition: string): FactCondition {
  return {
    fact: 'linked',
    link: XX_MA_COURT_LINK,
    quantifier: 'none',
    match: { direction: 'incoming', open: true, targetsTransition: [transition] },
  }
}

const happened = (event: string): FactCondition => ({ fact: 'event', event, occurred: true })

const BY_LAW_SELECT = [
  { event: XX_MA_EVENTS.recommendedApproval, outcome: 'approved' },
  { event: XX_MA_EVENTS.recommendedConditions, outcome: 'approved_with_conditions' },
  { event: XX_MA_EVENTS.recommendedDisapproval, outcome: 'denied' },
].map(({ event, outcome }) => ({ when: happened(event), outcome }))

const NO_OUTCOME = (why: string) =>
  `${why} The statute gives no outcome when this date passes, and the legislative body must still act on the application.`

export const XX_MA_LATE_MOVES: LifecycleTransition[] = [
  {
    key: 'recommendation_final',
    label: 'Recommendation final by operation of law',
    from: BEFORE_FINAL,
    to: BY_LAW_TO,
    action: BY_LAW_ACTION,
    actors: ['operation_of_law'],
    emits: ['final_action_taken'],
    outcomeLabels: BY_LAW_LABELS,
    publicText: BY_LAW_PUBLIC,
    effects: [{ type: 'add_decision_node', kind: 'legislative_decision' }, XX_MA_RESUBMISSION_BAR],
    operationOfLaw: {
      clock: XX_MA_LEGISLATIVE,
      trigger: 'on_finality',
      select: [
        ...BY_LAW_SELECT,
        {
          when: [happened(XX_MA_EVENTS.forwarded), happened(XX_MA_EVENTS.tieVote)],
          outcome: null,
          text: NO_OUTCOME(
            'The commission tied and did not break the tie, so it made no recommendation.',
          ),
        },
        {
          when: happened(XX_MA_EVENTS.forwarded),
          outcome: null,
          text: NO_OUTCOME(
            'The commission did not recommend in time, so it made no recommendation.',
          ),
        },
      ],
      effectiveOn: 'original_due',
    },
    ...cited,
  },
  {
    key: 'commission_final',
    label: 'Recommendation final by operation of law',
    from: BEFORE_FINAL,
    to: BY_LAW_TO,
    action: BY_LAW_ACTION,
    actors: ['operation_of_law'],
    emits: ['final_action_taken'],
    outcomeLabels: BY_LAW_LABELS,
    publicText: BY_LAW_PUBLIC,
    effects: [{ type: 'add_decision_node', kind: 'planning_decision' }, XX_MA_RESUBMISSION_BAR],
    operationOfLaw: {
      clock: XX_MA_REVIEW_WINDOW,
      trigger: 'on_finality',
      select: BY_LAW_SELECT,
      effectiveOn: 'clock_start',
    },
    ...cited,
  },
  {
    key: 'transmit_late',
    label: 'Sent to the legislative body',
    from: FIRED,
    action: { type: 'transmittal' },
    actors: ['land_board'],
    when: { fact: 'event', event: XX_MA_EVENTS.transmitted, occurred: false },
    lateEntry: true,
    emits: [XX_MA_EVENTS.transmitted],
  },
  {
    key: 'final_action_late',
    label: 'Legislative body final action',
    from: FIRED,
    to: XX_MA_FINAL_TO,
    action: XX_FINAL_ACTION,
    actors: ['council'],
    when: [...ACTED_ON_TIME, noPetitionAgainst('recommendation_final')],
    reopens: true,
    lateEntry: true,
    emits: ['final_action_taken'],
    outcomeLabels: {
      approved: 'Adopted',
      approved_with_conditions: 'Adopted with conditions',
      denied: 'Denied',
    },
    publicText: XX_FINAL_PUBLIC_TEXT,
    effects: [
      REVERSE,
      { type: 'supersede', transitions: ['recommendation_final'] },
      { type: 'add_decision_node', kind: 'legislative_decision' },
      XX_MA_RESUBMISSION_BAR,
    ],
    ...cited,
  },
  {
    key: 'request_review_late',
    label: 'Review by the legislative body requested',
    from: FIRED,
    to: 'with_legislative_body',
    action: XX_MA_REVIEW_ACTION,
    actors: ['aggrieved_person', 'council'],
    when: [...REQUESTABLE, noPetitionAgainst('commission_final')],
    reopens: true,
    lateEntry: true,
    emits: [XX_MA_EVENTS.reviewRequested],
    letterText: XX_REVIEW_LETTER,
    effects: [REVERSE, { type: 'supersede', transitions: ['commission_final'] }],
    ...cited,
  },
]
