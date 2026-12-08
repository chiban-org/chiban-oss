import type { Lifecycle, LifecycleState, StatePack } from '@/features/packs/schema'
import { XX_COMBINED_KEY, XX_COMBINED_PACK } from './vocabulary/linksAuthority'

export const XX_VARIANCE_SLOT = 'xx.variance_board'

function slotState(s: LifecycleState): LifecycleState {
  if (s.authorityBy === undefined) return s
  return {
    ...s,
    authorityBy: {
      ...s.authorityBy,
      cases: s.authorityBy.cases.map((c) => ({ ...c, authority: XX_VARIANCE_SLOT })),
    },
  }
}

function slotLifecycle(l: Lifecycle): Lifecycle {
  if (l.key !== XX_COMBINED_KEY) return l
  return {
    ...l,
    states: l.states.map(slotState),
    transitions: l.transitions.map((t) =>
      t.key === 'decide_variance' ? { ...t, actors: [XX_VARIANCE_SLOT] } : t,
    ),
  }
}

const m = XX_COMBINED_PACK.manifest

export const XX_SLOT_AUTHORITY_PACK: StatePack = {
  ...XX_COMBINED_PACK,
  manifest: {
    ...m,
    authoritySlots: [
      ...(m.authoritySlots ?? []),
      {
        key: XX_VARIANCE_SLOT,
        label: 'Variance board',
        citation: {
          label: 'Vellmora Boards Act 5',
          url: 'https://laws.example/vellmora/boards-act',
        },
        boardTypes: ['land_board', 'review_panel'],
        boundBy: 'town',
      },
    ],
    lifecycles: (m.lifecycles ?? []).map(slotLifecycle),
  },
}
