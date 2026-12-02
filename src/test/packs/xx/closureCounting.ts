import type { CountingPolicy } from '@/features/packs/schema'
import { XX_COUNTING } from './calendar'

export const XX_CLOSURES_COUNT: { counting: CountingPolicy } = {
  counting: {
    ...XX_COUNTING,
    officeClosures: { intermediate: 'count', citation: 'Vellmora Calendar Act 8' },
  },
}
