import { AppError, ErrorIds } from '@/constants/errorIds'
import { EFFECT_PARAMS } from './params'
import type { EffectDef } from './types'

export const BIND_SLOT: EffectDef = {
  paramsSchema: EFFECT_PARAMS.bind_slot,
  apply() {
    return Promise.reject(new AppError(ErrorIds.DB_INVARIANT, 'not built: bind_slot'))
  },
}
