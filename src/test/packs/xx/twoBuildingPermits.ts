import type { StatePack } from '@/features/packs/schema'
import { xxPackWith } from './variants'

export const XX_TWO_BUILDING_PERMITS: StatePack = xxPackWith({
  roles: {
    classifications: { buildingPermit: ['xx.building_permit', 'xx.trade_permit'] },
  },
})
