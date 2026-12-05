import { err, ok } from '@/types/result'
import { EFFECT_PARAMS } from './params'
import type { EffectDef } from './types'

export const START_FOLLOW_UP: EffectDef = {
  paramsSchema: EFFECT_PARAMS.start_follow_up,
  async apply(_tx, ctx, params) {
    const started = await ctx.startClock(params.clock as string, ctx.lastEventSeq)
    return started === 'not_bound' ? err('clock_not_bound') : ok(undefined)
  },
}
