import type { LifecycleTransition, StatePack } from '@/features/packs/schema'
import { stepsClock, xxReviewWith } from './stepsKit'

export const XX_RELIEF_2 = { label: 'Vellmora Relief Act 2', url: 'https://laws.example/relief/2' }
export const XX_OFFER_RESPONSE = 'xx.offer.response'
export const XX_OFFER_MADE = 'xx.offer_made'
export const XX_OFFER_ANSWERED = 'xx.offer_answered'

const OPTIONS = [
  { key: 'variance', label: 'Variance' },
  { key: 'density_bonus', label: 'Density bonus' },
  { key: 'land_swap', label: 'Land swap' },
]

const OFFER: LifecycleTransition = {
  key: 'offer',
  label: 'Make a settlement offer',
  from: 'before_land_board',
  action: { type: 'offer', options: OPTIONS },
  actors: ['official'],
  emits: [XX_OFFER_MADE],
  citation: XX_RELIEF_2,
}

const RESPOND: LifecycleTransition = {
  key: 'answer_offer',
  label: 'Record the answer to the offer',
  from: 'before_land_board',
  to: { accepted: 'settled', rejected: null },
  action: { type: 'offer_response', options: OPTIONS },
  actors: ['official'],
  emits: [XX_OFFER_ANSWERED],
  itemised: [
    {
      field: 'accepted_option',
      label: 'Option accepted',
      from: { transition: 'offer', field: 'options', mode: 'choice' },
    },
  ],
  citation: XX_RELIEF_2,
}

export const XX_OFFERS: StatePack = xxReviewWith({
  states: [{ key: 'settled', label: 'Settled', category: 'closed_approved', terminal: true }],
  transitions: [OFFER, RESPOND],
  rules: [
    stepsClock(XX_OFFER_RESPONSE, {
      label: 'Answer the offer',
      citation: XX_RELIEF_2,
      whose: 'applicant',
      startEvent: XX_OFFER_MADE,
      length: { unit: 'days', value: 30 },
      consequence: { kind: 'none_stated', text: 'An offer not answered in time is rejected.' },
      satisfiedBy: [XX_OFFER_ANSWERED],
    }),
  ],
  events: [
    { key: XX_OFFER_MADE, label: 'Settlement offer made' },
    { key: XX_OFFER_ANSWERED, label: 'Settlement offer answered' },
  ],
})
