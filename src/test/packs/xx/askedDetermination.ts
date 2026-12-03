import type { StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { xxPackWith } from './variants'

export const XX_ASKED_DETERMINATION_KEY = 'xx.wetland_buffer'

export const XX_ASKED_DETERMINATION: StatePack = xxPackWith({
  manifest: {
    classifications: XX_PACK.manifest.classifications.map((c) =>
      c.key === 'xx.building_permit'
        ? { ...c, determinationKeys: [XX_ASKED_DETERMINATION_KEY] }
        : c,
    ),
  },
})
