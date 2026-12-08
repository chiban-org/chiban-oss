import type { LifecycleTransition, StatePack } from '@/features/packs/schema'
import { stepsClock, xxReviewWith } from './stepsKit'

export const XX_ACT_50 = {
  label: 'Vellmora Permit Act 50',
  url: 'https://laws.example/vellmora/50',
}
export const XX_RESPONSE_REVIEW = 'xx.response_review'
export const XX_RESPONSE_FILED = 'xx.response_filed'
export const XX_RESPONSE_COMPLETE = 'xx.response_complete'

const DISAPPROVE: LifecycleTransition = {
  key: 'disapprove',
  label: 'Disapprove with reasons',
  from: 'before_land_board',
  to: 'disapproved',
  action: {
    type: 'staff_action',
    extraFields: [{ key: 'reasons', label: 'Reasons', type: 'textarea', required: true }],
  },
  actors: ['official'],
  itemised: [{ field: 'reasons', label: 'Reasons', requireCitation: true }],
  citation: XX_ACT_50,
}

const RESPOND: LifecycleTransition = {
  key: 'respond',
  label: 'Record the response',
  from: 'disapproved',
  to: 'response_review',
  action: {
    type: 'staff_action',
    extraFields: [{ key: 'addressed', label: 'Items addressed', type: 'textarea', required: true }],
  },
  actors: ['official'],
  emits: [XX_RESPONSE_FILED],
  itemised: [
    {
      field: 'addressed',
      label: 'Items addressed',
      from: { transition: 'disapprove', field: 'reasons', mode: 'subset' },
      coversEmits: XX_RESPONSE_COMPLETE,
    },
  ],
  effects: [{ type: 'emit_if_covered' }],
  citation: XX_ACT_50,
}

const DEEM: LifecycleTransition = {
  key: 'deem_approved',
  label: 'Approved by law on the response',
  from: 'response_review',
  to: 'approved_on_response',
  action: { type: 'staff_action' },
  actors: ['operation_of_law'],
  operationOfLaw: {
    clock: XX_RESPONSE_REVIEW,
    trigger: 'on_elapse',
    effectiveOn: 'adjusted_due',
    precondition: { fact: 'event', event: XX_RESPONSE_COMPLETE, occurred: true },
  },
  citation: XX_ACT_50,
}

export const XX_ITEMISED: StatePack = xxReviewWith({
  states: [
    { key: 'disapproved', label: 'Disapproved', category: 'open' },
    { key: 'response_review', label: 'Reviewing the response', category: 'open' },
    {
      key: 'approved_on_response',
      label: 'Approved on the response',
      category: 'closed_approved',
      terminal: true,
    },
  ],
  transitions: [DISAPPROVE, RESPOND, DEEM],
  rules: [
    stepsClock(XX_RESPONSE_REVIEW, {
      label: 'Review the response',
      citation: XX_ACT_50,
      startEvent: XX_RESPONSE_FILED,
      length: { unit: 'days', value: 15 },
      consequence: {
        kind: 'lifecycle_outcome',
        text: 'A response that addresses every reason is approved when the review runs out.',
      },
    }),
  ],
  events: [
    { key: XX_RESPONSE_FILED, label: 'Response filed' },
    { key: XX_RESPONSE_COMPLETE, label: 'Response addresses every reason' },
  ],
})
