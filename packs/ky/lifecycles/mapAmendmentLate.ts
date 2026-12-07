import type { FactCondition, LifecycleTransition } from '@/features/packs/schema'
import { KY_MA_EVENTS } from '../events'
import { KY_APPEAL_OF } from '../lifecycleRoles'
import { KY_STATUTE_IDS, krs } from '../urls'
import {
  CITE_REVIEW,
  KY_ACTED_ON_TIME,
  KY_APPEAL_PENDING,
  KY_FINAL_LABELS,
  KY_FINAL_PUBLIC_TEXT,
  KY_FINAL_TO,
  KY_MA_LEGISLATIVE,
  KY_MA_REVIEW_WINDOW,
  KY_REQUESTABLE,
  KY_RESUBMISSION_BAR,
  KY_REVIEW_ACTION,
} from './mapAmendmentMoves'
import { KY_FINAL_ACTION } from './mapAmendmentVote'

const CITE_RECOMMENDATION_FINAL = {
  label: 'KRS 100.211(2)(i), 100.347(5)',
  url: krs(KY_STATUTE_IDS.krs100211),
}
const CITE_FINAL = { label: 'KRS 100.211(2)(h), (8)', url: krs(KY_STATUTE_IDS.krs100211) }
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
    link: KY_APPEAL_OF,
    quantifier: 'none',
    match: {
      direction: 'incoming',
      inCategory: KY_APPEAL_PENDING,
      targetsTransition: [transition],
    },
  }
}

const happened = (event: string): FactCondition => ({ fact: 'event', event, occurred: true })

const BY_LAW_SELECT = [
  { event: KY_MA_EVENTS.recommendedApproval, outcome: 'approved' },
  { event: KY_MA_EVENTS.recommendedConditions, outcome: 'approved_with_conditions' },
  { event: KY_MA_EVENTS.recommendedDisapproval, outcome: 'denied' },
].map(({ event, outcome }) => ({ when: happened(event), outcome }))

const NO_OUTCOME = (why: string) =>
  `${why} The statute gives no outcome when this date passes, and the legislative body must still act on the application.`

export const KY_MA_LATE_MOVES: LifecycleTransition[] = [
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
    effects: [{ type: 'add_decision_node', kind: 'legislative_decision' }, KY_RESUBMISSION_BAR],
    operationOfLaw: {
      clock: KY_MA_LEGISLATIVE,
      trigger: 'on_finality',
      select: [
        ...BY_LAW_SELECT,
        {
          when: [happened(KY_MA_EVENTS.forwarded), happened(KY_MA_EVENTS.tieVote)],
          outcome: null,
          text: NO_OUTCOME(
            'The commission tied and did not break the tie, so it made no recommendation.',
          ),
        },
        {
          when: happened(KY_MA_EVENTS.forwarded),
          outcome: null,
          text: NO_OUTCOME(
            'The commission did not recommend in time, so it made no recommendation.',
          ),
        },
      ],
      effectiveOn: 'original_due',
    },
    citation: CITE_RECOMMENDATION_FINAL,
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
    effects: [{ type: 'add_decision_node', kind: 'planning_decision' }, KY_RESUBMISSION_BAR],
    operationOfLaw: {
      clock: KY_MA_REVIEW_WINDOW,
      trigger: 'on_finality',
      select: BY_LAW_SELECT,
      effectiveOn: 'clock_start',
    },
    citation: CITE_REVIEW,
  },
  {
    key: 'transmit_late',
    label: 'Sent to the legislative body',
    from: FIRED,
    action: { type: 'transmittal' },
    actors: ['planning_commission'],
    when: { fact: 'event', event: KY_MA_EVENTS.transmitted, occurred: false },
    lateEntry: true,
    emits: [KY_MA_EVENTS.transmitted],
  },
  {
    key: 'final_action_late',
    label: 'Legislative body final action',
    from: FIRED,
    to: KY_FINAL_TO,
    action: KY_FINAL_ACTION,
    actors: ['legislative_body'],
    when: [...KY_ACTED_ON_TIME, noPetitionAgainst('recommendation_final')],
    reopens: true,
    lateEntry: true,
    emits: ['final_action_taken'],
    outcomeLabels: KY_FINAL_LABELS,
    publicText: KY_FINAL_PUBLIC_TEXT,
    effects: [
      REVERSE,
      { type: 'supersede', transitions: ['recommendation_final'] },
      { type: 'add_decision_node', kind: 'legislative_decision' },
      KY_RESUBMISSION_BAR,
    ],
    citation: CITE_FINAL,
  },
  {
    key: 'request_review_late',
    label: 'Review by the legislative body requested',
    from: FIRED,
    to: 'with_legislative_body',
    action: KY_REVIEW_ACTION,
    actors: ['aggrieved_person', 'legislative_body'],
    when: [...KY_REQUESTABLE, noPetitionAgainst('commission_final')],
    reopens: true,
    lateEntry: true,
    emits: [KY_MA_EVENTS.reviewRequested],
    letterText: { '*': 'Review by the legislative body was asked for on {on}.' },
    effects: [REVERSE, { type: 'supersede', transitions: ['commission_final'] }],
    citation: CITE_REVIEW,
  },
]
