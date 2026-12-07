import type { FactCondition, LifecycleTransition } from '@/features/packs/schema'
import { KY_MA_EVENTS } from '../events'
import { KY_APPEAL_OF } from '../lifecycleRoles'
import { KY_STATUTE_IDS, krs } from '../urls'
import { KY_FINAL_ACTION, KY_RECOMMEND_ACTION } from './mapAmendmentVote'

export const KY_MA_COMMISSION = 'ky.ma.commission'
export const KY_MA_TIE = 'ky.ma.tie'
export const KY_MA_LEGISLATIVE = 'ky.ma.legislative'
export const KY_MA_REVIEW_WINDOW = 'ky.ma.review_window'

const CITE_VOTE = {
  label: 'KRS 100.211(2)(b), (c), (f), (g)',
  url: krs(KY_STATUTE_IDS.krs100211),
}
const CITE_FINAL = { label: 'KRS 100.211(2)(h), (8)', url: krs(KY_STATUTE_IDS.krs100211) }
export const CITE_REVIEW = { label: 'KRS 100.2111', url: krs(KY_STATUTE_IDS.krs1002111) }
export const CITE_CLOSE = { label: 'KRS 100.211', url: krs(KY_STATUTE_IDS.krs100211) }

const REGIME_2111: FactCondition = {
  fact: 'localOption',
  option: 'map_amendment_regime',
  is: 'krs_100_2111',
}
const REGIME_211: FactCondition = {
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

const COMMISSION_OPEN: FactCondition[] = [
  deadlineNotPassed(KY_MA_COMMISSION),
  deadlineNotPassed(KY_MA_TIE),
]

export const KY_APPEAL_PENDING: ['intake', 'open', 'decided'] = ['intake', 'open', 'decided']

export const KY_NO_OPEN_PETITION: FactCondition = {
  fact: 'linked',
  link: KY_APPEAL_OF,
  quantifier: 'none',
  match: { direction: 'incoming', inCategory: KY_APPEAL_PENDING },
}

export const KY_ACTED_ON_TIME: FactCondition[] = [
  happened(KY_MA_EVENTS.transmitted, true),
  { fact: 'atLeast', n: 1, of: [REGIME_211, happened(KY_MA_EVENTS.reviewRequested, true)] },
  {
    fact: 'atLeast',
    n: 1,
    of: [deadlineNotPassed(KY_MA_LEGISLATIVE), happened(KY_MA_EVENTS.forwarded, true)],
  },
]

export const KY_REQUESTABLE: FactCondition[] = [
  REGIME_2111,
  deadlineNotPassed(KY_MA_REVIEW_WINDOW),
  happened(KY_MA_EVENTS.reviewRequested, false),
]

export const KY_REVIEW_ACTION = {
  type: 'review_request',
  statuses: ['pending', 'certified'],
} as const
export const KY_FINAL_TO = {
  approved: 'adopted',
  approved_with_conditions: 'adopted',
  denied: 'denied',
}

export const KY_RESUBMISSION_BAR = {
  type: 'resubmission_bar',
  outcomes: ['denied'],
  months: 24,
  appliesWhen: { fact: 'localOption', option: 'map_amendment_resubmission_bar', is: true },
  citation: { label: 'KRS 100.213(2)', url: krs(KY_STATUTE_IDS.krs100213) },
} as const

export const KY_FINAL_PUBLIC_TEXT = {
  approved: '{legislativeBody} adopted the amendment, final vote {on}.',
  approved_with_conditions:
    '{legislativeBody} adopted the amendment with conditions, final vote {on}.',
  denied: '{legislativeBody} denied the amendment, final vote {on}.',
}

export const KY_FINAL_LABELS = {
  approved: 'Adopted',
  approved_with_conditions: 'Adopted with conditions',
  denied: 'Denied',
}

const IN_COMMISSION = ['commission_review', 'tied']
const BEFORE_FINAL = ['awaiting_legislative_body', 'with_legislative_body']

export const KY_MA_MOVES: LifecycleTransition[] = [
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
    actors: ['planning_commission'],
    when: COMMISSION_OPEN,
    emits: [KY_MA_EVENTS.tieVote],
    publicText: { tie: '{actor} tied, voted {on}.' },
    citation: CITE_VOTE,
  },
  {
    key: 'recommend',
    label: 'Commission recommendation',
    from: IN_COMMISSION,
    to: 'awaiting_legislative_body',
    action: KY_RECOMMEND_ACTION,
    actors: ['planning_commission'],
    when: COMMISSION_OPEN,
    emits: [KY_MA_EVENTS.recommendationMade, KY_MA_EVENTS.recommendationVoted],
    outcomeEmits: {
      approved: [KY_MA_EVENTS.recommendedApproval],
      approved_with_conditions: [KY_MA_EVENTS.recommendedConditions],
      denied: [KY_MA_EVENTS.recommendedDisapproval],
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
    citation: CITE_VOTE,
  },
  {
    key: 'forward',
    label: 'Forwarded without a recommendation',
    from: IN_COMMISSION,
    to: 'awaiting_legislative_body',
    action: { type: 'record_lapse', clocks: [KY_MA_COMMISSION, KY_MA_TIE] },
    actors: ['official'],
    emits: [KY_MA_EVENTS.recommendationMade, KY_MA_EVENTS.forwarded],
    publicText: {
      '*': 'The case went to the {legislativeBody} without a recommendation on {on}.',
    },
    letterText: {
      '*': 'The commission forwards this case without a recommendation. The record of the proceeding is transmitted with this letter.',
    },
    citation: CITE_VOTE,
  },
  {
    key: 'transmit',
    label: 'Sent to the legislative body',
    from: BEFORE_FINAL,
    to: 'with_legislative_body',
    action: { type: 'transmittal' },
    actors: ['planning_commission'],
    when: happened(KY_MA_EVENTS.transmitted, false),
    emits: [KY_MA_EVENTS.transmitted],
  },
  {
    key: 'request_review',
    label: 'Review by the legislative body requested',
    from: BEFORE_FINAL,
    to: 'with_legislative_body',
    action: KY_REVIEW_ACTION,
    actors: ['aggrieved_person', 'legislative_body'],
    when: KY_REQUESTABLE,
    emits: [KY_MA_EVENTS.reviewRequested],
    letterText: { '*': 'Review by the legislative body was asked for on {on}.' },
    citation: CITE_REVIEW,
  },
  {
    key: 'final_action',
    label: 'Legislative body final action',
    from: 'with_legislative_body',
    to: KY_FINAL_TO,
    action: KY_FINAL_ACTION,
    actors: ['legislative_body'],
    when: KY_ACTED_ON_TIME,
    emits: ['final_action_taken'],
    outcomeLabels: KY_FINAL_LABELS,
    publicText: KY_FINAL_PUBLIC_TEXT,
    effects: [{ type: 'add_decision_node', kind: 'legislative_decision' }, KY_RESUBMISSION_BAR],
    citation: CITE_FINAL,
  },
  {
    key: 'close',
    label: 'Close',
    from: ['adopted', 'final_by_law'],
    to: 'closed',
    action: { type: 'staff_action' },
    actors: ['official'],
    when: [KY_NO_OPEN_PETITION, { fact: 'clocksOpen', is: false }],
    citation: CITE_CLOSE,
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
    purpose: 'withdraw',
    citation: CITE_CLOSE,
  },
  {
    key: 'withdraw_by_applicant',
    label: 'Withdraw',
    from: ['filed', 'commission_review', 'tied', ...BEFORE_FINAL],
    to: 'withdrawn',
    action: { type: 'staff_action' },
    actors: ['applicant'],
    purpose: 'withdraw',
    citation: CITE_CLOSE,
  },
]
