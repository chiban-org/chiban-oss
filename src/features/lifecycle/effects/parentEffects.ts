import { eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { caseTransitions } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { evaluateCondition, loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { parentLinkOf } from '@/features/lifecycle/links/caseLinks'
import { invokeLinked } from '@/features/lifecycle/links/childMoves'
import { STEP_PAYLOAD_KEYS } from '@/features/lifecycle/steps/payloads'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import type { OnlyWhen } from '@/features/packs/schema/factConditions'
import { err, ok, type Result } from '@/types/result'
import { findActiveHold, placeHold, releaseHold } from '../holds/caseHolds'
import { EFFECT_PARAMS, type EffectSpec } from './params'
import type { EffectContext, EffectDef, EffectError } from './types'

async function parentOf(tx: Tx, ctx: EffectContext, linkKind: unknown) {
  const link = await parentLinkOf(tx, ctx.case)
  if (link === null || link.linkKind !== linkKind) return null
  return { link, parent: { kind: link.toKind, id: link.toId } }
}

async function lockedParentAllows(
  tx: Tx,
  ctx: EffectContext,
  parent: CaseRef,
  params: EffectSpec,
) {
  await lockCaseRow(tx, parent)
  const when = params.parentWhen as OnlyWhen | undefined
  if (when === undefined) return true
  const facts = await loadFactContext(tx, parent, ctx.signal, {}, ctx.recordedAt)
  return evaluateCondition({ ...facts, moveOn: ctx.effectiveOn }, when)
}

export const SUSPEND_PARENT: EffectDef = {
  paramsSchema: EFFECT_PARAMS.suspend_parent,
  async apply(tx, ctx, params) {
    const found = await parentOf(tx, ctx, params.link)
    if (found === null) return err('no_parent')
    if (!(await lockedParentAllows(tx, ctx, found.parent, params))) return ok(undefined)
    const placed = await placeHold(
      tx,
      {
        case: found.parent,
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

export const RESUME_PARENT: EffectDef = {
  paramsSchema: EFFECT_PARAMS.resume_parent,
  async apply(tx, ctx, params) {
    const found = await parentOf(tx, ctx, params.link)
    if (found === null) return err('no_parent')
    if (!(await lockedParentAllows(tx, ctx, found.parent, params))) return ok(undefined)
    const hold = await findActiveHold(tx, {
      case: found.parent,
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
    return released.ok ? ok(undefined) : err('hold_not_active')
  },
}

async function rulingCopiedFrom(tx: Tx, transitionId: string): Promise<Record<string, unknown>> {
  const [row] = await tx
    .select({ payload: caseTransitions.payload })
    .from(caseTransitions)
    .where(eq(caseTransitions.id, transitionId))
  const payload = (row?.payload ?? {}) as Record<string, unknown>
  const keys: readonly string[] = STEP_PAYLOAD_KEYS.court_ruling
  return Object.fromEntries(Object.entries(payload).filter(([k]) => keys.includes(k)))
}

async function recordOnParent(
  tx: Tx,
  ctx: EffectContext,
  params: EffectSpec,
): Promise<Result<void, EffectError>> {
  const found = await parentOf(tx, ctx, params.link)
  if (found === null) return err('no_parent')
  if (!(await lockedParentAllows(tx, ctx, found.parent, params))) return ok(undefined)
  const kindInput = params.kindInput as Record<string, string> | undefined
  const moved = await invokeLinked(
    tx,
    {
      target: found.parent,
      child: ctx.case,
      childTransitionId: ctx.transitionId,
      link: found.link,
      transitionKey: params.transition as string,
      decidedBy: null,
      effectiveOn: ctx.effectiveOn,
      payload: await rulingCopiedFrom(tx, ctx.transitionId),
      ...(kindInput === undefined ? {} : { kindInput }),
    },
    ctx.signal,
    ctx.recordedAt,
  )
  return moved.ok ? ok(undefined) : err('parent_move_failed')
}

export const REVERSE_PARENT: EffectDef = {
  paramsSchema: EFFECT_PARAMS.reverse_parent,
  apply: recordOnParent,
}

export const REMAND_PARENT: EffectDef = {
  paramsSchema: EFFECT_PARAMS.remand_parent,
  apply: recordOnParent,
}

export const SUPERSEDE_PARENT: EffectDef = {
  paramsSchema: EFFECT_PARAMS.supersede_parent,
  apply: recordOnParent,
}
