import { EFFECT_PARAMS } from '@/features/lifecycle/vocabulary/links/keys'
import type { EffectDef } from '../types'

export type AmendParentConditionsError = 'no_conditions' | 'no_recorder'

export const AMEND_PARENT_CONDITIONS: EffectDef = {
  paramsSchema: EFFECT_PARAMS.amend_parent_conditions,
  async apply(tx, ctx, params) {
    const { amendParentConditions } = await import('./parentMoves')
    return await amendParentConditions(tx, ctx, params)
  },
}
