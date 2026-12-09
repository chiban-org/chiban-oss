import { PACK_CODE } from '@packs/nh/code'
import { NH_SOURCE } from '@packs/nh/source'
import type { StatePack } from '@/features/packs/schema'
import { statePackFrom } from '@/features/packs/source/statePackFrom'

export const NH_PACK: StatePack = statePackFrom(NH_SOURCE, PACK_CODE)
