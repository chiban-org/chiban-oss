import { restoreReviewPeriodOnReinstatement } from '@/features/permitReview/nextPeriod'
import { ok } from '@/types/result'
import { EFFECT_PARAMS } from './params'
import type { EffectDef } from './types'

export const RESTORE_REVIEW_PERIOD: EffectDef = {
  paramsSchema: EFFECT_PARAMS.restore_review_period,
  async apply(tx, ctx) {
    await restoreReviewPeriodOnReinstatement(tx, ctx.case.id, ctx.signal)
    return ok(undefined)
  },
}
