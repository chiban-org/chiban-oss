import type { StatePack } from '@/features/packs/schema'
import { XX_RESTRICTION_FEE } from './followUps'
import { XX_MAP_AMENDMENT } from './mapAmendment'
import { XX_MA_CERTIFICATE } from './mapAmendmentKeys'

export const XX_MAP_AMENDMENT_FEE: StatePack = {
  ...XX_MAP_AMENDMENT,
  restrictionFee: XX_RESTRICTION_FEE,
  manifest: {
    ...XX_MAP_AMENDMENT.manifest,
    roles: {
      ...XX_MAP_AMENDMENT.manifest.roles,
      rules: {
        ...XX_MAP_AMENDMENT.manifest.roles.rules,
        restrictionCertificate: XX_MA_CERTIFICATE,
      },
    },
  },
}
