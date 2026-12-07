import { AppError, ErrorIds } from '@/constants/errorIds'
import { EFFECT_PARAMS } from './params'
import type { EffectDef } from './types'

export const SET_PARCEL_AREA: EffectDef = {
  paramsSchema: EFFECT_PARAMS.set_parcel_area,
  apply() {
    return Promise.reject(new AppError(ErrorIds.DB_INVARIANT, 'not built: set_parcel_area'))
  },
}
