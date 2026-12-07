import { writeParcelArea } from '@/features/areas/parcelAreas'
import { parcelOfApplication } from '@/features/areas/pinArea'
import { err, ok } from '@/types/result'
import { EFFECT_PARAMS } from './params'
import type { EffectDef } from './types'

export const SET_PARCEL_AREA: EffectDef = {
  paramsSchema: EFFECT_PARAMS.set_parcel_area,
  async apply(tx, ctx, params) {
    if (ctx.case.kind !== 'application') return err('no_target')
    const parcelId = await parcelOfApplication(tx, ctx.case.id)
    if (parcelId === null) return err('no_target')
    const written = await writeParcelArea(tx, {
      parcelId,
      areaKind: String(params.areaKind),
      validFrom: ctx.effectiveOn,
      setByTransitionId: ctx.transitionId,
      recordedBy: ctx.recordedBy.kind === 'system' ? null : ctx.recordedBy.userId,
    })
    return written.ok ? ok(undefined) : err('adjustment_refused')
  },
}
