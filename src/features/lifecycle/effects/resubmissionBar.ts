import { ok } from '@/types/result'
import { EFFECT_PARAMS } from './params'
import type { EffectDef } from './types'

export const RESUBMISSION_BAR: EffectDef = {
  paramsSchema: EFFECT_PARAMS.resubmission_bar,
  apply: () => Promise.resolve(ok(undefined)),
}
