import type { AreaKind, LifecycleTransition, StatePack } from '@/features/packs/schema'
import { xxVotesPack } from './votesPack'

export const XX_CLASS_ONE = 'xx.class_one'
export const XX_SEATS_CITY = 'xx.votes_city'
export const XX_SEATS_ETJ = 'xx.votes_etj'
export const XX_USE_VARIANCE = 'xx.use_variance_sought'
export const SEEK_USE_VARIANCE = 'seek_use_variance'
export const XX_BOARDS_ACT_4 = {
  label: 'Vellmora Boards Act 4',
  url: 'https://laws.example/vellmora/boards-act',
}

const DECISIONS = ['approved', 'approved_with_conditions', 'denied']

export const SEEK: LifecycleTransition = {
  key: SEEK_USE_VARIANCE,
  label: 'Record that a use variance is sought',
  from: 'under_review',
  action: { type: 'staff_action' },
  actors: ['official'],
  emits: [XX_USE_VARIANCE],
  citation: XX_BOARDS_ACT_4,
}

const AREAS: AreaKind[] = [
  { key: XX_SEATS_CITY, label: 'City', caseKinds: ['application'] },
  { key: XX_SEATS_ETJ, label: 'Extraterritorial area', caseKinds: ['application'] },
]

export const XX_SEATS_PACK: StatePack = xxVotesPack({
  decide: (t) => ({
    ...t,
    action: {
      type: 'body_vote',
      outcomes: DECISIONS,
      bodySize: true,
      thresholds: [{ votes: 'majority_of_entire_body' }],
      excludeSeats: [
        {
          seatClass: XX_CLASS_ONE,
          when: { fact: 'event', event: XX_USE_VARIANCE, occurred: true },
        },
      ],
      extraterritorialVotes: { when: { fact: 'parcelArea', in: [XX_SEATS_ETJ] } },
    },
    citation: XX_BOARDS_ACT_4,
  }),
  transitions: [SEEK],
  events: [{ key: XX_USE_VARIANCE, label: 'Use variance sought' }],
  manifest: {
    seatClasses: [{ key: XX_CLASS_ONE, label: 'Class I' }],
    areaKinds: AREAS,
    defaultArea: XX_SEATS_CITY,
  },
})
