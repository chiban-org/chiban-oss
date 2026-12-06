import type { StatePack } from '@/features/packs/schema'
import { XX_EXEMPTING_DETERMINATION } from './followUps'
import { XX_MAP_AMENDMENT } from './mapAmendment'
import { XX_MA_CLASSIFICATION_KEY } from './mapAmendmentRules'

export const XX_MAP_AMENDMENT_EXEMPT: StatePack = {
  ...XX_MAP_AMENDMENT,
  manifest: {
    ...XX_MAP_AMENDMENT.manifest,
    classifications: XX_MAP_AMENDMENT.manifest.classifications.map((c) =>
      c.key === XX_MA_CLASSIFICATION_KEY
        ? { ...c, restrictionExemptDetermination: XX_EXEMPTING_DETERMINATION }
        : c,
    ),
  },
}
