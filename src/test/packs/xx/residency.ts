import type { StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { xxPackWith } from './variants'

export const XX_RESIDENCY_RULE = {
  citation: 'Vellmora Records Act 8',
  categories: [
    {
      key: 'resident',
      label: 'A resident of Vellmora',
      citation: 'Vellmora Records Act 8(1)',
      inStatement: true,
    },
    {
      key: 'news_gathering',
      label: 'A news-gathering organization',
      citation: 'Vellmora Records Act 8(2)',
      inStatement: false,
    },
  ],
} as const

export const XX_RESIDENCY: StatePack = xxPackWith({
  pack: {
    recordsRequests: {
      ...XX_PACK.recordsRequests,
      residency: XX_RESIDENCY_RULE,
      delayInspection: { citation: 'Vellmora Records Act 8' },
    },
  },
})
