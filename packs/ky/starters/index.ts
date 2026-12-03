import type { StarterBundle } from '@/features/packs/schema'
import { KY_ADMIN_APPEAL_STARTER } from './boards/adminAppeal'
import { KY_CONDITIONAL_USE_STARTER } from './boards/conditionalUse'
import { KY_FINAL_PLAT_STARTER, KY_PRELIMINARY_PLAT_STARTER } from './boards/plats'
import { KY_VARIANCE_STARTER } from './boards/variance'
import { KY_BUILDING_STARTER } from './building'
import { KY_ELECTRICAL_STARTER } from './electrical'
import { KY_MAP_AMENDMENT_STARTER } from './mapAmendment'
import { KY_SINGLE_FAMILY_STARTER } from './singleFamily'

export const KY_STARTERS: StarterBundle[] = [
  KY_BUILDING_STARTER,
  KY_SINGLE_FAMILY_STARTER,
  KY_ELECTRICAL_STARTER,
  KY_MAP_AMENDMENT_STARTER,
  KY_VARIANCE_STARTER,
  KY_CONDITIONAL_USE_STARTER,
  KY_ADMIN_APPEAL_STARTER,
  KY_PRELIMINARY_PLAT_STARTER,
  KY_FINAL_PLAT_STARTER,
]

export { KY_MAILED_NOTICE_TEXT, KY_SIGN_TEXT } from './boards/mapAmendmentTemplates'
