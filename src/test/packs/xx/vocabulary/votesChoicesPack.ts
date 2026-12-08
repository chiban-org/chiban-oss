import { XX_BOARDS_ACT_3, xxVotesPack } from './votesPack'

export const XX_CHOICES_NO_MAJORITY = 'xx.choices_no_majority'
const DECISIONS = ['approved', 'approved_with_conditions', 'denied']
const DECIDED = ['board_vote', 'final_action_taken']

export const XX_VOTE_CHOICES_PACK = xxVotesPack({
  decide: (t) => ({
    ...t,
    to: {
      approved: 'decided',
      approved_with_conditions: 'decided',
      denied: 'denied',
      no_majority: null,
    },
    action: {
      type: 'body_vote',
      outcomes: DECISIONS,
      noMajority: true,
      bodySize: true,
      thresholds: [{ votes: { fraction: [2, 3] } }],
    },
    emits: [],
    outcomeEmits: {
      approved: DECIDED,
      approved_with_conditions: DECIDED,
      denied: DECIDED,
      no_majority: [XX_CHOICES_NO_MAJORITY],
    },
    citation: XX_BOARDS_ACT_3,
  }),
  transitions: [
    {
      key: 'close_without_majority',
      label: 'Close after no majority',
      from: 'under_review',
      to: 'denied',
      action: { type: 'staff_action' },
      actors: ['official'],
      when: { fact: 'event', event: XX_CHOICES_NO_MAJORITY, occurred: true },
      citation: XX_BOARDS_ACT_3,
    },
  ],
  events: [{ key: XX_CHOICES_NO_MAJORITY, label: 'No majority' }],
})
