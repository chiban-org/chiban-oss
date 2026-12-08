import { eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { caseTransitions } from '@/db/schema'
import type { EffectContext, EffectDef } from '@/features/lifecycle/effects/types'
import { pinnedLifecycle, transitionOf } from '@/features/lifecycle/pinnedLifecycle'
import { afterCaseEvents } from '@/features/lifecycle/runner/afterEvents'
import { runClockStep } from '@/features/lifecycle/runner/clockStep'
import { coversEvery } from '@/features/lifecycle/steps/vocabulary/itemised'
import { appendCaseEvents } from '@/features/lifecycle/store/events'
import { loadPack } from '@/features/packs/loadPack'
import type { Lifecycle } from '@/features/packs/schema/lifecycle'
import { ok } from '@/types/result'
import { earlierItems } from './earlierMove'
import { EFFECT_PARAMS } from './keys'

async function movedLifecycle(tx: Tx, transitionId: string) {
  const [row] = await tx
    .select({
      key: caseTransitions.lifecycleKey,
      version: caseTransitions.lifecycleVersion,
      transitionKey: caseTransitions.transitionKey,
    })
    .from(caseTransitions)
    .where(eq(caseTransitions.id, transitionId))
  if (row === undefined) return null
  const lifecycle = pinnedLifecycle(loadPack(), row.key, row.version)
  const transition = transitionOf(lifecycle, row.transitionKey)
  return transition === null ? null : { lifecycle, transition }
}

async function coveredEvents(tx: Tx, ctx: EffectContext, lifecycle: Lifecycle, key: string) {
  const transition = transitionOf(lifecycle, key)
  const out: string[] = []
  for (const spec of transition?.itemised ?? []) {
    if (spec.coversEmits === undefined || spec.from === undefined) continue
    const earlier = await earlierItems(tx, ctx.case, spec.from, ctx.transitionId)
    if (earlier !== null && coversEvery(ctx.payload[spec.field], earlier)) {
      out.push(spec.coversEmits)
    }
  }
  return out
}

export const EMIT_IF_COVERED: EffectDef = {
  paramsSchema: EFFECT_PARAMS.emit_if_covered,
  async apply(tx, ctx) {
    const moved = await movedLifecycle(tx, ctx.transitionId)
    if (moved === null) return ok(undefined)
    const keys = await coveredEvents(tx, ctx, moved.lifecycle, moved.transition.key)
    if (keys.length === 0) return ok(undefined)
    const emitted = await appendCaseEvents(
      tx,
      ctx.case,
      keys.map((key) => ({
        key,
        effectiveOn: ctx.effectiveOn,
        source: 'transition' as const,
        sourceId: ctx.transitionId,
      })),
      ctx.recordedAt,
    )
    const step = { ref: ctx.case, lifecycle: moved.lifecycle, emitted, entered: null }
    await runClockStep(tx, { ...step, decisionFacts: {}, now: ctx.recordedAt }, ctx.signal)
    await afterCaseEvents(tx, ctx.case, emitted, null, ctx.signal, ctx.recordedAt)
    return ok(undefined)
  },
}
