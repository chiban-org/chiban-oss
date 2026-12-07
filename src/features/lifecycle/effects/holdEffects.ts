import { holdsOnMembers } from '@/features/lifecycle/links/memberHolds'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { err, ok } from '@/types/result'
import { findActiveHold, placeHold, releaseHold } from '../holds/caseHolds'
import { EFFECT_PARAMS } from './params'
import type { EffectContext, EffectDef } from './types'

function targetOf(ctx: EffectContext, target: unknown) {
  return target === 'parent' ? ctx.parent : ctx.case
}

export const PLACE_HOLD: EffectDef = {
  paramsSchema: EFFECT_PARAMS.place_hold,
  async apply(tx, ctx, params) {
    if (params.target === 'members') {
      return await holdsOnMembers(
        tx,
        ctx,
        { holdKind: params.holdKind as string, place: true },
        ctx.signal,
      )
    }
    const target = targetOf(ctx, params.target)
    if (target === null) return err('no_parent')
    const placed = await placeHold(
      tx,
      {
        case: target,
        holdKind: params.holdKind as string,
        source: ctx.case,
        placedOn: ctx.effectiveOn,
        byTransitionId: ctx.transitionId,
      },
      ctx.signal,
    )
    return placed.ok ? ok(undefined) : err('hold_exists')
  },
}

export const RELEASE_HOLD: EffectDef = {
  paramsSchema: EFFECT_PARAMS.release_hold,
  async apply(tx, ctx, params) {
    if (params.target === 'members') {
      return await holdsOnMembers(
        tx,
        ctx,
        { holdKind: params.holdKind as string, place: false },
        ctx.signal,
      )
    }
    const target = targetOf(ctx, params.target)
    if (target === null) return err('no_parent')
    if (params.target === 'parent') await lockCaseRow(tx, target)
    const hold = await findActiveHold(tx, {
      case: target,
      holdKind: params.holdKind as string,
      source: ctx.case,
    })
    if (hold === null) return params.ifActive === true ? ok(undefined) : err('hold_not_active')
    const released = await releaseHold(
      tx,
      { holdId: hold.id, releasedOn: ctx.effectiveOn, byTransitionId: ctx.transitionId },
      ctx.recordedBy,
      ctx.signal,
    )
    if (released.ok) return ok(undefined)
    return released.error === 'not_active' && params.ifActive === true
      ? ok(undefined)
      : err('hold_not_active')
  },
}
