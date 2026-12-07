import { DECISION_OUTCOMES } from '@/features/packs/schema/factConditions'
import { err, ok } from '@/types/result'
import { EFFECT_PARAMS } from './params'
import type { EffectDef } from './types'

export const EMIT_ON_PARENT: EffectDef = {
  paramsSchema: EFFECT_PARAMS.emit_on_parent,
  async apply(_tx, ctx, params) {
    if (ctx.parent === null) return err('no_parent')
    const outcome = DECISION_OUTCOMES.find((o) => o === ctx.outcome)
    await ctx.emit(ctx.parent, params.event as string, outcome === undefined ? {} : { outcome })
    return ok(undefined)
  },
}
