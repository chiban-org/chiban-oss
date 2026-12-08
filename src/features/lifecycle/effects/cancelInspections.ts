import {
  cancelOpenInspections,
  type PermitStateReason,
} from '@/features/inspections/permitStateEffect'
import { ok } from '@/types/result'
import { EFFECT_PARAMS } from './params'
import type { EffectDef } from './types'

export const CANCEL_OPEN_INSPECTIONS: EffectDef = {
  paramsSchema: EFFECT_PARAMS.cancel_open_inspections,
  async apply(tx, ctx, params) {
    if (ctx.case.kind !== 'application') return ok(undefined)
    await cancelOpenInspections(tx, ctx.case.id, params.reason as PermitStateReason, ctx.signal, {
      effectiveOn: ctx.effectiveOn,
      now: ctx.recordedAt,
    })
    return ok(undefined)
  },
}
