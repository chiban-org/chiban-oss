import type { Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { type CaseLinkRow, linkKindOf } from '@/features/lifecycle/links/caseLinks'
import { invokeLinked } from '@/features/lifecycle/links/childMoves'
import {
  lockParentFirst,
  parentLinkThrough,
  transitionOnCase,
} from '@/features/lifecycle/links/parentLocks'
import { pinnedLifecycle, transitionOf } from '@/features/lifecycle/pinnedLifecycle'
import { admissibleRange, rangeScopeOf } from '@/features/lifecycle/runner/dateRange'
import { lockEmitTarget } from '@/features/lifecycle/runner/emitTargetLock'
import type { DeciderRef } from '@/features/lifecycle/runner/types'
import { STEP_PAYLOAD_KEYS } from '@/features/lifecycle/steps/payloads'
import { loadPack } from '@/features/packs/loadPack'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import type { EffectSpec } from '../params'
import type { EffectContext, EffectError } from '../types'
import { amendingUser, syncAmendedConditions } from './amendedConditions'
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

interface ReachedParent {
  link: CaseLinkRow
  parent: CaseRef
  transitionKey: string
  effectiveOn: CivilDate
}

async function reachedParent(
  tx: Tx,
  ctx: EffectContext,
  found: { link: CaseLinkRow; parent: CaseRef },
  transitionKey: string,
): Promise<Result<ReachedParent, EffectError>> {
  const planned = await transitionOnCase(tx, found.parent, transitionKey)
  if (planned !== null) await lockParentFirst(tx, found.parent, planned)
  const row = await lockEmitTarget(tx, found.parent)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) {
    return err('no_parent')
  }
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const transition = transitionOf(lifecycle, transitionKey)
  if (transition === null || ![transition.from].flat().includes(row.state)) {
    return err('parent_move_failed')
  }
  const range = await admissibleRange(
    tx,
    found.parent,
    { now: ctx.recordedAt, signal: ctx.signal },
    rangeScopeOf(transition),
  )
  return ok({
    ...found,
    transitionKey: transition.key,
    effectiveOn: laterOf(ctx.effectiveOn, range.earliestOn),
  })
}

async function moveParent(
  tx: Tx,
  ctx: EffectContext,
  reached: ReachedParent,
  move: { decidedBy: DeciderRef | null; payload: Record<string, unknown> },
): Promise<Result<void, EffectError>> {
  const moved = await invokeLinked(
    tx,
    {
      target: reached.parent,
      child: ctx.case,
      childTransitionId: ctx.transitionId,
      link: reached.link,
      transitionKey: reached.transitionKey,
      effectiveOn: reached.effectiveOn,
      ...move,
    },
    ctx.signal,
    ctx.recordedAt,
  )
  return moved.ok ? ok(undefined) : err('parent_move_failed')
}

export async function decideParent(
  tx: Tx,
  ctx: EffectContext,
  params: EffectSpec,
): Promise<Result<void, EffectError>> {
  const found = await parentLinkThrough(tx, ctx.case, String(params.link))
  if (found === null) return err('no_parent')
  if (!decidesParent(linkKindOf(found.link.linkKind))) return err('parent_not_decidable')
  const reached = await reachedParent(tx, ctx, found, String(params.transition))
  if (!reached.ok) return reached
  return await moveParent(tx, ctx, reached.value, {
    decidedBy: ctx.decidedBy,
    payload: rulingOf(ctx, params.outcome, reached.value.effectiveOn),
  })
}

export async function amendParentConditions(
  tx: Tx,
  ctx: EffectContext,
  params: EffectSpec,
): Promise<Result<void, EffectError>> {
  const conditions = ctx.payload.conditions
  if (typeof conditions !== 'string' || conditions.trim() === '') return err('no_conditions')
  const found = await parentLinkThrough(tx, ctx.case, String(params.link))
  if (found === null) return err('no_parent')
  const changedBy = amendingUser(ctx)
  if (changedBy === null) return err('no_recorder')
  const reached = await reachedParent(tx, ctx, found, String(params.transition))
  if (!reached.ok) return reached
  const moved = await moveParent(tx, ctx, reached.value, {
    decidedBy: null,
    payload: { conditions },
  })
  if (!moved.ok) return moved
  await syncAmendedConditions(tx, reached.value.parent, conditions, changedBy)
  return ok(undefined)
}
