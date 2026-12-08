import type { LifecycleTransition, StatePack } from '@/features/packs/schema'
import { xxVotesPack } from './votesPack'
import { SEEK, XX_BOARDS_ACT_4, XX_CLASS_ONE, XX_USE_VARIANCE } from './votesSeats'

export const ADVISORY_VOTE = 'advisory_vote'

const DECISIONS = ['approved', 'approved_with_conditions', 'denied']
const ON_USE_VARIANCE = [
  { seatClass: XX_CLASS_ONE, when: { fact: 'event', event: XX_USE_VARIANCE, occurred: true } },
] as const

const ADVISORY: LifecycleTransition = {
  key: ADVISORY_VOTE,
  label: 'Vote an advisory opinion',
  from: 'under_review',
  action: {
    type: 'body_vote',
    outcomes: ['approved', 'denied'],
    excludeSeats: ON_USE_VARIANCE,
  },
  actors: ['land_board'],
  citation: XX_BOARDS_ACT_4,
}

export const XX_ROSTER_PACK: StatePack = xxVotesPack({
  decide: (t) => ({
    ...t,
    action: {
      type: 'body_vote',
      outcomes: DECISIONS,
      bodySize: true,
      denominator: 'eligible',
      thresholds: [{ votes: 'majority_of_entire_body' }],
      excludeSeats: ON_USE_VARIANCE,
    },
    citation: XX_BOARDS_ACT_4,
  }),
  transitions: [SEEK, ADVISORY],
  events: [{ key: XX_USE_VARIANCE, label: 'Use variance sought' }],
  manifest: { seatClasses: [{ key: XX_CLASS_ONE, label: 'Class I' }] },
})
