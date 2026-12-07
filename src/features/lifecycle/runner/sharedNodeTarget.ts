import type { Tx } from '@/db/client'
import {
  type AppealDecisionNodeParams,
  decisionNodeApplicationOf,
} from '@/features/appeals/appealDecisionNode'
import { emitsOn, emitTargetOf } from '@/features/lifecycle/effects/emitOnParent'
import type { EffectSpec } from '@/features/lifecycle/effects/params'
import type { EffectContext } from '@/features/lifecycle/effects/types'
import { lockEmitTarget } from './emitTargetLock'

export async function lockTargetSharedWithNode(
  tx: Tx,
  ctx: EffectContext,
  specs: readonly EffectSpec[],
): Promise<void> {
  if (ctx.case.kind !== 'appeal') return
  const node = specs.find((s) => s.type === 'add_decision_node')
  const emit = specs.find((s) => s.type === 'emit_on_parent' && emitsOn(ctx, s))
  if (node === undefined || emit === undefined) return
  if (specs.indexOf(node) > specs.indexOf(emit)) return
  const target = await emitTargetOf(tx, ctx, emit)
  if (target?.kind !== 'application') return
  const params = node as unknown as AppealDecisionNodeParams
  if ((await decisionNodeApplicationOf(tx, ctx.case.id, params)) !== target.id) return
  await lockEmitTarget(tx, target)
}
