import type { Lifecycle, StatePack } from '@/features/packs/schema'
import { XX_VT_APPEALS } from './vermontAppeal'

export const XX_APPEAL_BODY_SLOT = 'xx.appeal_body'

function withSlotDismissal(l: Lifecycle): Lifecycle {
  if (l.key !== 'xx.board_appeal') return l
  return {
    ...l,
    transitions: [
      ...l.transitions,
      {
        key: 'dismiss',
        label: 'Dismiss the appeal',
        from: 'filed',
        to: 'withdrawn',
        action: { type: 'body_vote', outcomes: ['dismiss'] },
        actors: [XX_APPEAL_BODY_SLOT],
      },
    ],
  }
}

export const XX_APPEAL_SLOT: StatePack = {
  ...XX_VT_APPEALS,
  manifest: {
    ...XX_VT_APPEALS.manifest,
    lifecycles: (XX_VT_APPEALS.manifest.lifecycles ?? []).map(withSlotDismissal),
    authoritySlots: [
      {
        key: XX_APPEAL_BODY_SLOT,
        label: 'Appeal body',
        citation: {
          label: 'Vellmora Appeals Act 7',
          url: 'https://laws.example/vellmora/appeals-act',
        },
        boardTypes: ['review_panel'],
        boundBy: 'town',
      },
    ],
  },
}
