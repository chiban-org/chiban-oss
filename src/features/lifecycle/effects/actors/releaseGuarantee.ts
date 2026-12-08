import { eq } from 'drizzle-orm'
import { performanceGuarantees } from '@/db/schema'
import { guaranteeRelease } from '@/features/lifecycle/vocabulary/steps/guarantees'
import { EFFECT_PARAMS } from '@/features/lifecycle/vocabulary/steps/keys'
import { err, ok } from '@/types/result'
import type { EffectDef } from '../types'

export const RELEASE_GUARANTEE: EffectDef = {
  paramsSchema: EFFECT_PARAMS.release_guarantee,
  async apply(tx, ctx, params) {
    const shareBps = params.shareBps as number | undefined
    const release = await guaranteeRelease(tx, ctx.case, shareBps, true)
    if (!release.ok) return err(release.error)
    const heldCents = release.value.heldCents - release.value.releasedCents
    await tx
      .update(performanceGuarantees)
      .set({ heldCents, releasedOn: heldCents === 0 ? ctx.effectiveOn : null })
      .where(eq(performanceGuarantees.id, release.value.id))
    return ok(undefined)
  },
}
