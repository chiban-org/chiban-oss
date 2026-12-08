import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema'
import {
  XX_NY_COUNTY_DISAPPROVED,
  XX_NY_COUNTY_REPLY,
  XX_NY_COUNTY_SILENT,
  XX_NY_LAND_USE_ACT,
  XX_NY_REFERRAL_ACT,
  XX_NY_REFERRAL_ANSWERED,
  XX_NY_REFERRAL_SENT,
  XX_NY_REVIEW_ACT,
  XX_NY_SEQRA_COMPLETE,
} from './newYorkRules'

export const XX_NY_MEMBER_KEY = 'xx.ny_member'
export const XX_NY_PROJECT_KEY = 'xx.ny_project'

const DECIDING_BOARD = 'land_board'

const TIMELY_COUNTY_DISAPPROVAL = [
  { fact: 'event', event: XX_NY_COUNTY_DISAPPROVED, occurred: true },
  { fact: 'eventDate', event: XX_NY_COUNTY_DISAPPROVED, onOrBefore: { daysBeforeTransition: 2 } },
] as const

const MEMBER_TRANSITIONS: LifecycleTransition[] = [
  {
    key: 'take_up',
    label: 'Take up the application',
    from: 'filed',
    to: 'before_board',
    action: { type: 'staff_action' },
    actors: ['official'],
  },
  {
    key: 'refer',
    label: 'Refer to the county planning agency',
    from: 'before_board',
    action: { type: 'referral', recipient: 'Vellmora County Planning' },
    actors: ['official'],
    emits: [XX_NY_REFERRAL_SENT],
    citation: XX_NY_REFERRAL_ACT,
  },
  {
    key: 'county_reply',
    label: 'Record the county reply',
    from: 'before_board',
    action: {
      type: 'referral_reply',
      outcomes: ['approve', 'disapprove', 'modify'],
      conditions: true,
    },
    actors: ['other_local_government'],
    when: [
      { fact: 'clock', clock: XX_NY_COUNTY_REPLY, status: 'running' },
      { fact: 'event', event: XX_NY_COUNTY_SILENT, occurred: false },
    ],
    emits: [XX_NY_REFERRAL_ANSWERED],
    outcomeEmits: { disapprove: [XX_NY_COUNTY_DISAPPROVED] },
    citation: XX_NY_REFERRAL_ACT,
  },
  {
    key: 'county_silent',
    label: 'No county reply in time',
    from: 'before_board',
    action: { type: 'staff_action', outcomes: ['no_recommendation'] },
    actors: ['operation_of_law'],
    emits: [XX_NY_COUNTY_SILENT],
    operationOfLaw: {
      clock: XX_NY_COUNTY_REPLY,
      trigger: 'on_elapse',
      select: [
        {
          when: { fact: 'event', event: XX_NY_REFERRAL_SENT, occurred: true },
          outcome: 'no_recommendation',
        },
      ],
      effectiveOn: 'adjusted_due',
    },
    citation: XX_NY_REFERRAL_ACT,
  },
  {
    key: 'decide',
    label: 'Decide',
    from: 'before_board',
    to: { approved: 'granted', denied: 'denied' },
    action: {
      type: 'body_vote',
      outcomes: ['approved', 'denied'],
      bodySize: true,
      thresholds: [
        {
          when: [...TIMELY_COUNTY_DISAPPROVAL],
          outcomes: ['approved'],
          votes: 'majority_plus_one_of_entire_body',
        },
        { votes: 'majority_of_those_voting' },
      ],
    },
    actors: [DECIDING_BOARD],
    purpose: 'decide',
    when: { fact: 'event', event: XX_NY_SEQRA_COMPLETE, occurred: true },
    citation: XX_NY_LAND_USE_ACT,
  },
]

export const XX_NY_MEMBER: Lifecycle = {
  key: XX_NY_MEMBER_KEY,
  version: 1,
  caseKind: 'application',
  initial: 'filed',
  states: [
    { key: 'filed', label: 'Filed', category: 'intake' },
    {
      key: 'before_board',
      label: 'Before the board',
      category: 'open',
      authority: DECIDING_BOARD,
    },
    { key: 'granted', label: 'Granted', category: 'closed_approved', terminal: true },
    { key: 'denied', label: 'Denied', category: 'closed_denied', terminal: true },
  ],
  transitions: MEMBER_TRANSITIONS,
}

export const XX_NY_PROJECT: Lifecycle = {
  key: XX_NY_PROJECT_KEY,
  version: 1,
  caseKind: 'project_case',
  initial: 'lead_agency_review',
  states: [
    { key: 'lead_agency_review', label: 'Lead agency review', category: 'open' },
    {
      key: 'negative_declaration',
      label: 'Negative declaration issued',
      category: 'closed_other',
      terminal: true,
    },
  ],
  transitions: [
    {
      key: 'negative_declaration',
      label: 'Issue a negative declaration',
      from: 'lead_agency_review',
      to: 'negative_declaration',
      action: { type: 'staff_action' },
      actors: ['official'],
      emits: [XX_NY_SEQRA_COMPLETE],
      citation: XX_NY_REVIEW_ACT,
    },
  ],
}
