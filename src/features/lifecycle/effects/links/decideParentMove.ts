import type { Tx } from '@/db/client'
import { linkKindOf } from '@/features/lifecycle/links/caseLinks'
import { invokeLinked } from '@/features/lifecycle/links/childMoves'
import {
  lockParentFirst,
  parentLinkThrough,
  transitionOnCase,
} from '@/features/lifecycle/links/parentLocks'
import { pinnedLifecycle, transitionOf } from '@/features/lifecycle/pinnedLifecycle'
import { admissibleRange, rangeScopeOf } from '@/features/lifecycle/runner/dateRange'
import { lockEmitTarget } from '@/features/lifecycle/runner/emitTargetLock'
import { STEP_PAYLOAD_KEYS } from '@/features/lifecycle/steps/payloads'
import { loadPack } from '@/features/packs/loadPack'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import type { EffectSpec } from '../params'
import type { EffectContext, EffectError } from '../types'
import { decidesParent } from './decideParent'

function laterOf(a: CivilDate, b: CivilDate | null): CivilDate {
  return b !== null && compareCivil(b, a) === 1 ? b : a
}

function rulingOf(
  ctx: EffectContext,
  outcome: unknown,
  ruledOn: CivilDate,
): Record<string, unknown> {
  const keys: readonly string[] = STEP_PAYLOAD_KEYS.court_ruling
  const copied = Object.fromEntries(Object.entries(ctx.payload).filter(([k]) => keys.includes(k)))
  return {
    ...copied,
    ...(typeof outcome === 'string' ? { outcome } : {}),
    ruled_on: ruledOn,
  }
}

export async function decideParent(
  tx: Tx,
  ctx: EffectContext,
  params: EffectSpec,
): Promise<Result<void, EffectError>> {
  const found = await parentLinkThrough(tx, ctx.case, String(params.link))
  if (found === null) return err('no_parent')
  if (!decidesParent(linkKindOf(found.link.linkKind))) return err('parent_not_decidable')
  const planned = await transitionOnCase(tx, found.parent, String(params.transition))
  if (planned !== null) await lockParentFirst(tx, found.parent, planned)
  const row = await lockEmitTarget(tx, found.parent)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) {
    return err('no_parent')
  }
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const transition = transitionOf(lifecycle, String(params.transition))
  if (transition === null || ![transition.from].flat().includes(row.state)) {
    return err('parent_move_failed')
  }
  const range = await admissibleRange(
    tx,
    found.parent,
    { now: ctx.recordedAt, signal: ctx.signal },
    rangeScopeOf(transition),
  )
  const effectiveOn = laterOf(ctx.effectiveOn, range.earliestOn)
  const moved = await invokeLinked(
    tx,
    {
      target: found.parent,
      child: ctx.case,
      childTransitionId: ctx.transitionId,
      link: found.link,
      transitionKey: transition.key,
      decidedBy: ctx.decidedBy,
      effectiveOn,
      payload: rulingOf(ctx, params.outcome, effectiveOn),
    },
    ctx.signal,
    ctx.recordedAt,
  )
  return moved.ok ? ok(undefined) : err('parent_move_failed')
}
