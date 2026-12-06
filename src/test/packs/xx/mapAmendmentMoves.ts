import type { FactCondition, LifecycleTransition } from '@/features/packs/schema'
import {
  XX_MA_COMMISSION,
  XX_MA_COURT_LINK,
  XX_MA_EVENTS,
  XX_MA_LEGISLATIVE,
  XX_MA_REVIEW_WINDOW,
  XX_MA_TIE,
} from './mapAmendmentKeys'
import { XX_FINAL_ACTION, XX_RECOMMEND_ACTION } from './mapAmendmentVote'

export const XX_MA_CITATION = {
  label: 'Vellmora Permit Act 40',
  url: 'https://laws.example/vellmora/permit-act',
}

export const REGIME_2111: FactCondition = {
  fact: 'localOption',
  option: 'map_amendment_regime',
  is: 'krs_100_2111',
}
export const REGIME_211: FactCondition = {
  fact: 'localOption',
  option: 'map_amendment_regime',
  is: 'krs_100_211',
}

const deadlineNotPassed = (clock: string): FactCondition => ({
  fact: 'clockDeadline',
  clock,
  passed: false,
})
const happened = (event: string, occurred: boolean): FactCondition => ({
  fact: 'event',
  event,
  occurred,
})

export const COMMISSION_OPEN: FactCondition[] = [
  deadlineNotPassed(XX_MA_COMMISSION),
  deadlineNotPassed(XX_MA_TIE),
]
export const NO_OPEN_PETITION: FactCondition = {
  fact: 'linked',
  link: XX_MA_COURT_LINK,
  quantifier: 'none',
  match: { direction: 'incoming', open: true },
}
export const ACTED_ON_TIME: FactCondition[] = [
  happened(XX_MA_EVENTS.transmitted, true),
  {
    fact: 'atLeast',
    n: 1,
    of: [REGIME_211, happened(XX_MA_EVENTS.reviewRequested, true)],
  },
  {
    fact: 'atLeast',
    n: 1,
    of: [deadlineNotPassed(XX_MA_LEGISLATIVE), happened(XX_MA_EVENTS.forwarded, true)],
  },
]
export const REQUESTABLE: FactCondition[] = [
  REGIME_2111,
  deadlineNotPassed(XX_MA_REVIEW_WINDOW),
  happened(XX_MA_EVENTS.reviewRequested, false),
]

export const XX_MA_REVIEW_ACTION = {
  type: 'review_request',
  statuses: ['pending', 'certified'],
} as const
export const XX_MA_FINAL_TO = {
  approved: 'adopted',
  approved_with_conditions: 'adopted',
  denied: 'denied',
}
export const XX_MA_RESUBMISSION_BAR = {
  type: 'resubmission_bar',
  outcomes: ['denied'],
  months: 24,
  appliesWhen: { fact: 'localOption', option: 'map_amendment_resubmission_bar', is: true },
  citation: { label: 'Vellmora Code 9', url: 'https://laws.example/vellmora/code' },
} as const

export const XX_FINAL_PUBLIC_TEXT = {
  approved: '{legislativeBody} adopted the amendment, final vote {on}.',
  approved_with_conditions:
    '{legislativeBody} adopted the amendment with conditions, final vote {on}.',
  denied: '{legislativeBody} denied the amendment, final vote {on}.',
}
export const XX_REVIEW_LETTER = { '*': 'Review by the legislative body was asked for on {on}.' }

const cited = { citation: XX_MA_CITATION }
const IN_COMMISSION = ['commission_review', 'tied']
const BEFORE_FINAL = ['awaiting_legislative_body', 'with_legislative_body']

export const XX_MA_MOVES: LifecycleTransition[] = [
  {
    key: 'accept',
    label: 'Application complete',
    from: 'filed',
    to: 'commission_review',
    action: { type: 'completeness' },
    actors: ['official'],
    emits: ['application_completed'],
  },
  {
    key: 'record_tie',
    label: 'Commission tie vote',
    from: IN_COMMISSION,
    to: 'tied',
    action: { type: 'body_vote', outcomes: ['tie'], venue: 'held_hearing' },
    actors: ['land_board'],
    when: COMMISSION_OPEN,
    emits: [XX_MA_EVENTS.tieVote],
    publicText: { tie: '{actor} tied, voted {on}.' },
    ...cited,
  },
  {
    key: 'recommend',
    label: 'Commission recommendation',
    from: IN_COMMISSION,
    to: 'awaiting_legislative_body',
    action: XX_RECOMMEND_ACTION,
    actors: ['land_board'],
    when: COMMISSION_OPEN,
    emits: [XX_MA_EVENTS.recommendationMade, XX_MA_EVENTS.recommendationVoted],
    outcomeEmits: {
      approved: [XX_MA_EVENTS.recommendedApproval],
      approved_with_conditions: [XX_MA_EVENTS.recommendedConditions],
      denied: [XX_MA_EVENTS.recommendedDisapproval],
    },
    outcomeLabels: {
      approved: 'Approval',
      approved_with_conditions: 'Approval with conditions',
      denied: 'Disapproval',
    },
    publicText: {
      approved: '{actor} recommended approval, voted {on}.',
      approved_with_conditions: '{actor} recommended approval with conditions, voted {on}.',
      denied: '{actor} recommended disapproval, voted {on}.',
    },
    letterText: {
      '*': 'The recommendation and the record of the proceeding are transmitted with this letter.',
    },
    ...cited,
  },
  {
    key: 'forward',
    label: 'Forwarded without a recommendation',
    from: IN_COMMISSION,
    to: 'awaiting_legislative_body',
    action: { type: 'record_lapse', clocks: [XX_MA_COMMISSION, XX_MA_TIE] },
    actors: ['official'],
    emits: [XX_MA_EVENTS.recommendationMade, XX_MA_EVENTS.forwarded],
    publicText: {
      '*': 'The case went to the {legislativeBody} without a recommendation on {on}.',
    },
    letterText: {
      '*': 'The commission forwards this case without a recommendation. The record of the proceeding is transmitted with this letter.',
    },
    ...cited,
  },
  {
    key: 'transmit',
    label: 'Sent to the legislative body',
    from: BEFORE_FINAL,
    to: 'with_legislative_body',
    action: { type: 'transmittal' },
    actors: ['land_board'],
    when: happened(XX_MA_EVENTS.transmitted, false),
    emits: [XX_MA_EVENTS.transmitted],
  },
  {
    key: 'request_review',
    label: 'Review by the legislative body requested',
    from: BEFORE_FINAL,
    to: 'with_legislative_body',
    action: XX_MA_REVIEW_ACTION,
    actors: ['aggrieved_person', 'council'],
    when: REQUESTABLE,
    emits: [XX_MA_EVENTS.reviewRequested],
    letterText: XX_REVIEW_LETTER,
    ...cited,
  },
  {
    key: 'final_action',
    label: 'Legislative body final action',
    from: 'with_legislative_body',
    to: XX_MA_FINAL_TO,
    action: XX_FINAL_ACTION,
    actors: ['council'],
    when: ACTED_ON_TIME,
    emits: ['final_action_taken'],
    outcomeLabels: {
      approved: 'Adopted',
      approved_with_conditions: 'Adopted with conditions',
      denied: 'Denied',
    },
    publicText: XX_FINAL_PUBLIC_TEXT,
    effects: [{ type: 'add_decision_node', kind: 'legislative_decision' }, XX_MA_RESUBMISSION_BAR],
    ...cited,
  },
  {
    key: 'close',
    label: 'Close',
    from: ['adopted', 'final_by_law'],
    to: 'closed',
    action: { type: 'staff_action' },
    actors: ['official'],
    when: [NO_OPEN_PETITION, { fact: 'clocksOpen', is: false }],
    ...cited,
  },
  {
    key: 'withdraw',
    label: 'Withdraw',
    from: [
      'filed',
      'commission_review',
      'tied',
      'awaiting_legislative_body',
      'with_legislative_body',
      'adopted',
      'final_by_law',
    ],
    to: 'withdrawn',
    action: { type: 'staff_action' },
    actors: ['official'],
    ...cited,
  },
  {
    key: 'withdraw_by_applicant',
    label: 'Withdraw',
    from: ['filed', 'commission_review', 'tied', ...BEFORE_FINAL],
    to: 'withdrawn',
    action: { type: 'staff_action' },
    actors: ['applicant'],
    ...cited,
  },
]
