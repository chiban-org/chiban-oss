import type { Lifecycle, StatePack } from '@/features/packs/schema'
import { XX_TWO_BOARD_KEY, XX_TWO_BOARD_SITE } from './twoBoardDecision'

export const XX_DECIDING_SLOT = 'xx.deciding_board'

const m = XX_TWO_BOARD_SITE.manifest

function slotDecides(lifecycle: Lifecycle): Lifecycle {
  if (lifecycle.key !== XX_TWO_BOARD_KEY) return lifecycle
  return {
    ...lifecycle,
    transitions: lifecycle.transitions.map((t) =>
      t.key === 'decide' ? { ...t, actors: [XX_DECIDING_SLOT] } : t,
    ),
  }
}

export const XX_SLOT_BOARD_DECISION: StatePack = {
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
    lifecycles: (m.lifecycles ?? []).map(slotDecides),
  },
}
