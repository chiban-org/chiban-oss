import type { StatePack } from '@/features/packs/schema'
import { XX_REVIEW_RESTORE_KIND } from './holdKinds'
import { XX_PERMIT_REVIEW } from './permitReview'

export const XX_HOLD_REVIEW_PACK: StatePack = {
  ...XX_PERMIT_REVIEW,
  manifest: {
    ...XX_PERMIT_REVIEW.manifest,
    holdKinds: [...(XX_PERMIT_REVIEW.manifest.holdKinds ?? []), XX_REVIEW_RESTORE_KIND],
  },
}

export const XX_SUSPENDING_REVIEW_PACK: StatePack = {
  ...XX_HOLD_REVIEW_PACK,
  manifest: {
    ...XX_HOLD_REVIEW_PACK.manifest,
    roles: {
      ...XX_HOLD_REVIEW_PACK.manifest.roles,
      holds: { appealSuspension: XX_REVIEW_RESTORE_KIND.key, enforcementSuspension: null },
    },
  },
}
