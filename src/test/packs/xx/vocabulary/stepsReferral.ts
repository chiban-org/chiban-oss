import type { LifecycleTransition, StatePack } from '@/features/packs/schema'
import { withSwitchDefault } from '../lifecycleVariants'
import { stepsClock, xxReviewWith } from './stepsKit'

export const XX_ACT_53 = {
  label: 'Vellmora Permit Act 53',
  url: 'https://laws.example/vellmora/53',
}
export const XX_REFERRAL_REPLY = 'xx.referral.reply'
export const XX_REFERRAL_SENT = 'xx.referral_sent'
export const XX_REFERRAL_ANSWERED = 'xx.referral_answered'
export const XX_COUNTY_DISAPPROVED = 'xx.county_disapproved'
export const XX_REFERRAL_PRESUMED = 'xx.referral_presumed'

const REFER: LifecycleTransition = {
  key: 'refer_to_county',
  label: 'Refer to the county',
  from: 'before_land_board',
  action: { type: 'referral', recipient: 'Vellmora County Planning' },
  actors: ['official'],
  emits: [XX_REFERRAL_SENT],
  citation: XX_ACT_53,
}

const REPLY: LifecycleTransition = {
  key: 'county_reply',
  label: 'Record the county reply',
  from: 'before_land_board',
  action: {
    type: 'referral_reply',
    outcomes: ['approve', 'disapprove', 'modify'],
    conditions: true,
  },
  actors: ['other_local_government'],
  when: [
    { fact: 'clock', clock: XX_REFERRAL_REPLY, status: 'running' },
    { fact: 'event', event: XX_REFERRAL_PRESUMED, occurred: false },
  ],
  emits: [XX_REFERRAL_ANSWERED],
  outcomeEmits: { disapprove: [XX_COUNTY_DISAPPROVED] },
  citation: XX_ACT_53,
}

const PRESUME: LifecycleTransition = {
  key: 'presume_no_recommendation',
  label: 'No county recommendation in time',
  from: 'before_land_board',
  action: { type: 'staff_action', outcomes: ['presumed_no_recommendation'] },
  actors: ['operation_of_law'],
  emits: [XX_REFERRAL_PRESUMED],
  operationOfLaw: {
    clock: XX_REFERRAL_REPLY,
    trigger: 'on_elapse',
    select: [
      {
        when: { fact: 'event', event: XX_REFERRAL_SENT, occurred: true },
        outcome: 'presumed_no_recommendation',
      },
    ],
    effectiveOn: 'adjusted_due',
  },
  citation: XX_ACT_53,
}

const OVERRIDE: LifecycleTransition = {
  key: 'note_county_disapproval',
  label: 'Note that the board must override the county',
  from: 'before_land_board',
  action: { type: 'staff_action' },
  actors: ['official'],
  when: { fact: 'event', event: XX_COUNTY_DISAPPROVED, occurred: true },
  citation: XX_ACT_53,
}

export const XX_REFERRAL: StatePack = xxReviewWith({
  transitions: [REFER, REPLY, PRESUME, OVERRIDE],
  rules: [
    stepsClock(XX_REFERRAL_REPLY, {
      label: 'County reply to the referral',
      citation: XX_ACT_53,
      whose: 'third_party',
      startEvent: XX_REFERRAL_SENT,
      length: { unit: 'days', value: 30 },
      consequence: {
        kind: 'lifecycle_outcome',
        text: 'A county that does not reply in time is taken to make no recommendation.',
      },
      satisfiedBy: [XX_REFERRAL_ANSWERED],
    }),
  ],
  events: [
    { key: XX_REFERRAL_SENT, label: 'Referred to the county' },
    { key: XX_REFERRAL_ANSWERED, label: 'County replied' },
    { key: XX_COUNTY_DISAPPROVED, label: 'County disapproved' },
    { key: XX_REFERRAL_PRESUMED, label: 'No county recommendation' },
  ],
  manifest: withSwitchDefault('xx.silence_grants', false),
})
