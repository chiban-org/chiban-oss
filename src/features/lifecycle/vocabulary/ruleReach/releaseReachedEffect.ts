import type { EffectDef } from '@/features/lifecycle/effects/types'
import { releaseReachedHolds } from '@/features/lifecycle/holds/parcelReach'
import { err, ok } from '@/types/result'
import { EFFECT_PARAMS } from './keys'

export const RELEASE_REACHED_HOLDS_EFFECT: EffectDef = {
  paramsSchema: EFFECT_PARAMS.release_reached_holds,
  async apply(tx, ctx, params) {
    const released = await releaseReachedHolds(
      tx,
      {
        source: ctx.case,
        holdKind: params.holdKind as string,
        releasedOn: ctx.effectiveOn,
        byTransitionId: ctx.transitionId,
        actor: ctx.recordedBy,
        now: ctx.recordedAt,
      },
      ctx.signal,
    )
    return released ? ok(undefined) : err('reached_hold_not_released')
  },
}
