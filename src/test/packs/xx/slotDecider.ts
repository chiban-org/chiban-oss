import type { StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { XX_PERMIT_KEY } from './permitLifecycle'
import { XX_CITATION } from './phaseFourFields'

export const XX_ISSUING_SLOT = 'xx.issuing_office'

export const XX_SLOT_DECIDER: StatePack = {
  ...XX_PACK,
  manifest: {
    ...XX_PACK.manifest,
    authoritySlots: [
      {
        key: XX_ISSUING_SLOT,
        label: 'Issuing office',
        citation: XX_CITATION,
        boardTypes: ['review_panel'],
        boundBy: 'town',
      },
    ],
    lifecycles: (XX_PACK.manifest.lifecycles ?? []).map((l) =>
      l.key !== XX_PERMIT_KEY
        ? l
        : {
            ...l,
            transitions: l.transitions.map((t) =>
              t.key === 'issue' ? { ...t, actors: [...t.actors, XX_ISSUING_SLOT] } : t,
            ),
          },
    ),
  },
}
