import type { Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linksOf } from '@/features/lifecycle/links/caseLinks'
import { DECISION_OUTCOMES } from '@/features/packs/schema/factConditions'
import { err, ok } from '@/types/result'
import { EFFECT_PARAMS, type EffectSpec } from './params'
import type { EffectContext, EffectDef } from './types'

export function emitsOn(ctx: EffectContext, params: EffectSpec): boolean {
  const outcomes = params.outcomes as readonly string[] | undefined
  return outcomes === undefined || (ctx.outcome !== null && outcomes.includes(ctx.outcome))
}

async function linkedCase(tx: Tx, ref: CaseRef, linkKind: unknown): Promise<CaseRef | null> {
  if (typeof linkKind !== 'string') return null
  const open = (await linksOf(tx, ref)).filter((l) => l.linkKind === linkKind && l.endedOn === null)
  const link = open.at(-1)
  if (link === undefined) return null
  const outward = link.fromKind === ref.kind && link.fromId === ref.id
  return outward ? { kind: link.toKind, id: link.toId } : { kind: link.fromKind, id: link.fromId }
}

export async function emitTargetOf(
  tx: Tx,
  ctx: EffectContext,
  params: EffectSpec,
): Promise<CaseRef | null> {
  return (await linkedCase(tx, ctx.case, params.link)) ?? ctx.parent
}

export const EMIT_ON_PARENT: EffectDef = {
  paramsSchema: EFFECT_PARAMS.emit_on_parent,
  async apply(tx, ctx, params) {
    if (!emitsOn(ctx, params)) return ok(undefined)
    const target = await emitTargetOf(tx, ctx, params)
    if (target === null) return err('no_parent')
    const outcome = DECISION_OUTCOMES.find((o) => o === ctx.outcome)
    await ctx.emit(target, params.event as string, outcome === undefined ? {} : { outcome })
    return ok(undefined)
  },
}
