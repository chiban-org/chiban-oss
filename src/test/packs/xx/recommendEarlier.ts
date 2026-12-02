import type { CountingPolicy } from '@/features/packs/schema'
import { XX_COUNTING } from './calendar'

export const XX_RECOMMEND_EARLIER: { counting: CountingPolicy } = {
  counting: {
    ...XX_COUNTING,
    beforeDirection: {
      move: 'later',
      recommendEarlier: true,
      citation: 'Vellmora Calendar Act 9',
    },
  },
}
