import { err, ok } from '@/types/result'
import { EFFECT_PARAMS } from './params'
import type { EffectDef } from './types'

export const EMIT_ON_PARENT: EffectDef = {
  paramsSchema: EFFECT_PARAMS.emit_on_parent,
  async apply(_tx, ctx, params) {
    if (ctx.parent === null) return err('no_parent')
    await ctx.emit(ctx.parent, params.event as string)
    return ok(undefined)
  },
}
