import type { Lifecycle, LifecycleTransition, StatePack } from '@/features/packs/schema'
import { XX_TWO_BOARD_KEY, XX_TWO_BOARD_SITE } from './twoBoardDecision'

export const XX_DECIDING_SLOT = 'xx.deciding_board'
export const XX_DENYING_SLOT = 'xx.denying_board'

const m = XX_TWO_BOARD_SITE.manifest

type DecideChange = (t: LifecycleTransition) => LifecycleTransition | LifecycleTransition[]

function slotDecides(change: DecideChange): (lifecycle: Lifecycle) => Lifecycle {
  return (lifecycle) =>
    lifecycle.key !== XX_TWO_BOARD_KEY
      ? lifecycle
      : {
          ...lifecycle,
          transitions: lifecycle.transitions.flatMap((t) =>
            t.key === 'decide' ? change({ ...t, actors: [XX_DECIDING_SLOT] }) : [t],
          ),
        }
}

function townSlot(key: string, label: string) {
  return {
    key,
    label,
    citation: { label: 'Vellmora Boards Act 5', url: 'https://laws.example/vellmora/boards-act' },
    boardTypes: ['land_board', 'review_panel'],
    boundBy: 'town' as const,
  }
}

function slotPack(
  change: DecideChange,
  slots = [townSlot(XX_DECIDING_SLOT, 'Deciding board')],
): StatePack {
  return {
    ...XX_TWO_BOARD_SITE,
    manifest: {
      ...m,
      authoritySlots: slots,
      lifecycles: (m.lifecycles ?? []).map(slotDecides(change)),
    },
  }
}

export const XX_SLOT_BOARD_DECISION: StatePack = slotPack((t) => t)

const APPROVALS = ['approved', 'approved_with_conditions']

export const XX_SPLIT_SLOT_DECISION: StatePack = slotPack(
  (t): LifecycleTransition[] => [
    {
      ...t,
      to: { approved: 'decided', approved_with_conditions: 'decided' },
      action: { type: 'body_vote', outcomes: APPROVALS },
    },
    {
      ...t,
      key: 'decide_denial',
      label: 'Deny',
      to: { denied: 'denied' },
      action: { type: 'body_vote', outcomes: ['denied'] },
      actors: [XX_DENYING_SLOT],
    },
  ],
  [townSlot(XX_DECIDING_SLOT, 'Approving board'), townSlot(XX_DENYING_SLOT, 'Denying board')],
)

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
