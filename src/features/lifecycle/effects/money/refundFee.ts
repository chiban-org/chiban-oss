import type { EffectDef } from '@/features/lifecycle/effects/types'
import { EFFECT_PARAMS } from '@/features/lifecycle/vocabulary/refunds/keys'
import { settleRefund } from '@/features/money/settleRefund'
import { ok } from '@/types/result'

export const REFUND_FEE: EffectDef = {
  paramsSchema: EFFECT_PARAMS.refund_fee,
  async apply(tx, ctx, params) {
    await settleRefund(
      tx,
      ctx.case,
      { refundKey: params.refund as string, on: ctx.effectiveOn, byTransitionId: ctx.transitionId },
      ctx.signal,
    )
    return ok(undefined)
  },
}
