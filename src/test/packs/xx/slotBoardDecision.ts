import type { Lifecycle, LifecycleTransition, StatePack } from '@/features/packs/schema'
import { XX_TWO_BOARD_KEY, XX_TWO_BOARD_SITE } from './twoBoardDecision'

export const XX_DECIDING_SLOT = 'xx.deciding_board'

const m = XX_TWO_BOARD_SITE.manifest

type DecideChange = (t: LifecycleTransition) => LifecycleTransition

function slotDecides(change: DecideChange): (lifecycle: Lifecycle) => Lifecycle {
  return (lifecycle) =>
    lifecycle.key !== XX_TWO_BOARD_KEY
      ? lifecycle
      : {
          ...lifecycle,
          transitions: lifecycle.transitions.map((t) =>
            t.key === 'decide' ? change({ ...t, actors: [XX_DECIDING_SLOT] }) : t,
          ),
        }
}

function slotPack(change: DecideChange): StatePack {
  return {
    ...XX_TWO_BOARD_SITE,
    manifest: {
      ...m,
      authoritySlots: [
        {
          key: XX_DECIDING_SLOT,
          label: 'Deciding board',
          citation: {
            label: 'Vellmora Boards Act 5',
            url: 'https://laws.example/vellmora/boards-act',
          },
          boardTypes: ['land_board', 'review_panel'],
          boundBy: 'town',
        },
      ],
      lifecycles: (m.lifecycles ?? []).map(slotDecides(change)),
    },
  }
}

export const XX_SLOT_BOARD_DECISION: StatePack = slotPack((t) => t)

const DECIDED_EVENTS = ['board_vote', 'final_action_taken']

export const XX_SLOT_NO_MAJORITY: StatePack = slotPack((t) => ({
  ...t,
  to: {
    approved: 'decided',
    approved_with_conditions: 'decided',
    denied: 'denied',
    no_majority: null,
  },
  action: {
    type: 'body_vote',
    outcomes: ['approved', 'approved_with_conditions', 'denied'],
    noMajority: true,
    bodySize: true,
    thresholds: [{ votes: 'majority_of_entire_body' }],
  },
  emits: [],
  outcomeEmits: {
    approved: DECIDED_EVENTS,
    approved_with_conditions: DECIDED_EVENTS,
    denied: DECIDED_EVENTS,
  },
}))
