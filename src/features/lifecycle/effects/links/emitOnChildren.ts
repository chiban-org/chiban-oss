import type { Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linksOf } from '@/features/lifecycle/links/caseLinks'
import { lockEmitTarget } from '@/features/lifecycle/runner/emitTargetLock'
import { EFFECT_PARAMS } from '@/features/lifecycle/vocabulary/links/keys'
import { TERMINAL_CATEGORIES } from '@/features/packs/schema/stateCategories'
import { ok } from '@/types/result'
import type { EffectSpec } from '../params'
import type { EffectContext, EffectDef } from '../types'

async function childrenOf(tx: Tx, ctx: EffectContext, params: EffectSpec): Promise<CaseRef[]> {
  const kinds = params.links as readonly string[] | undefined
  const refs = (await linksOf(tx, ctx.case))
    .filter(
      (l) =>
        l.endedOn === null &&
        l.toKind === ctx.case.kind &&
        l.toId === ctx.case.id &&
        (kinds === undefined || kinds.includes(l.linkKind)),
    )
    .map((l): CaseRef => ({ kind: l.fromKind, id: l.fromId }))
  const unique = new Map(refs.map((r) => [`${r.kind}:${r.id}`, r]))
  return [...unique.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

async function isOpenUnderLock(tx: Tx, ref: CaseRef): Promise<boolean> {
  const row = await lockEmitTarget(tx, ref)
  const ended: readonly string[] = TERMINAL_CATEGORIES
  return row !== null && !ended.includes(row.stateCategory)
}

export const EMIT_ON_CHILDREN: EffectDef = {
  paramsSchema: EFFECT_PARAMS.emit_on_children,
  async apply(tx, ctx, params) {
    for (const child of await childrenOf(tx, ctx, params)) {
      if (params.openOnly === true && !(await isOpenUnderLock(tx, child))) continue
      await ctx.emit(child, String(params.event))
    }
    return ok(undefined)
  },
}
