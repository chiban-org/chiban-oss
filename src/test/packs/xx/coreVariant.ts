import type { StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { xxPackWith } from './variants'

export const XX_CORE_VARIANT: StatePack = xxPackWith({
  manifest: {
    classifications: XX_PACK.manifest.classifications.map(
      ({ lifecycleKey: _lifecycleKey, ...rest }) => rest,
    ),
    lifecycles: [],
    switches: [],
  },
})
