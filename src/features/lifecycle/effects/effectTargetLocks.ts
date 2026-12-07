import type { Tx } from '@/db/client'
import {
  type AppealDecisionNodeParams,
  decisionNodeApplicationOf,
} from '@/features/appeals/appealDecisionNode'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { lockCasesInIdOrder } from '@/features/lifecycle/links/prerequisite'
import { lockVestingPartners } from '@/features/vesting/partnerLocks'
import { emitsOn, emitTargetOf } from './emitOnParent'
import type { EffectSpec } from './params'
import type { EffectContext } from './types'

async function nodeApplications(tx: Tx, ctx: EffectContext, specs: readonly EffectSpec[]) {
  const refs: CaseRef[] = []
  for (const spec of specs.filter((s) => s.type === 'add_decision_node')) {
    const params = spec as unknown as AppealDecisionNodeParams
    const id = await decisionNodeApplicationOf(tx, ctx.case.id, params)
    if (id !== null) refs.push({ kind: 'application', id })
  }
  return refs
}

async function emitTargets(tx: Tx, ctx: EffectContext, specs: readonly EffectSpec[]) {
  const refs: CaseRef[] = []
  for (const spec of specs.filter((s) => s.type === 'emit_on_parent' && emitsOn(ctx, s))) {
    const target = await emitTargetOf(tx, ctx, spec)
    if (target !== null) refs.push(target)
  }
  return refs
}

export async function lockDecisionNodeTargets(
  tx: Tx,
  ctx: EffectContext,
  specs: readonly EffectSpec[],
): Promise<void> {
  if (ctx.case.kind !== 'appeal') return
  const targets = await emitTargets(tx, ctx, specs)
  if (targets.length === 0) return
  const nodes = await nodeApplications(tx, ctx, specs)
  if (nodes.length === 0) return
  const distinct = [
    ...new Map([...nodes, ...targets].map((r) => [`${r.kind}:${r.id}`, r])).values(),
  ]
  for (const ref of distinct) await lockVestingPartners(tx, ref)
  await lockCasesInIdOrder(tx, distinct)
}
