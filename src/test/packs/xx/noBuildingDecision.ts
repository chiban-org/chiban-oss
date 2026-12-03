import type { StatePack } from '@/features/packs/schema'
import { xxPackWith } from './variants'

export const XX_NO_BUILDING_DECISION: StatePack = xxPackWith({
  roles: { rules: { buildingPermitDecision: null } },
})
