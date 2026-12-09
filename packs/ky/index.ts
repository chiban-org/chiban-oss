import { PACK_CODE } from '@packs/ky/code'
import { KY_SOURCE } from '@packs/ky/source'
import type { StatePack } from '@/features/packs/schema'
import { statePackFrom } from '@/features/packs/source/statePackFrom'

export const KY_PACK: StatePack = statePackFrom(KY_SOURCE, PACK_CODE)
