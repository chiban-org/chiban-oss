import type { LifecycleTransition } from '@/features/packs/schema'
import { xxVotesPack } from './votesPack'

export const XX_PROTEST_VALID = 'xx.protest_valid'
export const RECORD_PROTEST = 'record_protest'
export const XX_PERMIT_ACT_52 = {
  label: 'Vellmora Permit Act 52',
  url: 'https://laws.example/vellmora/permit-act',
}

const DECISIONS = ['approved', 'approved_with_conditions', 'denied']

const PROTEST: LifecycleTransition = {
  key: RECORD_PROTEST,
  label: 'Record a protest petition',
  from: 'under_review',
  action: { type: 'protest_petition', measure: 'area', thresholdBps: 2000 },
  actors: ['official'],
  outcomeEmits: { valid: [XX_PROTEST_VALID] },
  citation: XX_PERMIT_ACT_52,
}

export const XX_PROTEST_PACK = xxVotesPack({
  decide: (t) => ({
    ...t,
    action: {
      type: 'body_vote',
      outcomes: DECISIONS,
      bodySize: true,
      thresholds: [
        {
          when: { fact: 'event', event: XX_PROTEST_VALID, occurred: true },
          votes: { fraction: [3, 4] },
        },
        { votes: 'majority_of_those_voting' },
      ],
    },
  }),
  transitions: [PROTEST],
  events: [{ key: XX_PROTEST_VALID, label: 'Valid protest petition' }],
})
