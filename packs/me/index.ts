import type { StatePack } from '@/features/packs/schema'
import { statePackFrom } from '@/features/packs/source/statePackFrom'
import { PACK_CODE } from './code'
import { ME_SOURCE } from './source'

export const ME_PACK: StatePack = statePackFrom(ME_SOURCE, PACK_CODE)
