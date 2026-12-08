import { randomUUID } from 'node:crypto'
import type { Tx } from '@/db/client'
import { requestedDays } from '@/features/lifecycle/clocks/extensionKinds'
import type { EffectContext, EffectDef } from '@/features/lifecycle/effects/types'
import { EFFECT_PARAMS } from '@/features/lifecycle/vocabulary/clockExtensions/keys'
import {
  type FractionCap,
  fractionProblem,
  poolProblem,
} from '@/features/lifecycle/vocabulary/clockExtensions/usage'
import { err, ok } from '@/types/result'
import { type ExtensionTarget, extensionTarget, kindProblem, writeExtension } from './extendClock'

async function targetsOf(tx: Tx, ctx: EffectContext, params: Record<string, unknown>) {
  const targets: ExtensionTarget[] = []
  for (const clock of params.clocks as string[]) {
    const target = await extensionTarget(tx, ctx, { clock, kind: params.kind as string })
    if (!target.ok) return target
    targets.push(target.value)
  }
  return ok(targets)
}

export const EXTEND_CLOCKS: EffectDef = {
  paramsSchema: EFFECT_PARAMS.extend_clocks,
  async apply(tx, ctx, params) {
    const days = requestedDays(params, ctx.payload)
    if (days === null) return err('adjustment_refused')
    const targets = await targetsOf(tx, ctx, params)
    if (!targets.ok) return err(targets.error)
    for (const target of targets.value) {
      const problem = await kindProblem(tx, ctx, target, days)
      if (problem !== null) return err(problem)
    }
    const cap = params.capFractionOf as FractionCap | undefined
    const kind = params.kind as string
    const ruleKeys = targets.value.map((t) => t.rule.key)
    const refused =
      (await fractionProblem(tx, ctx.case, { kind, days, cap })) ??
      (await poolProblem(tx, ctx.case, { ruleKeys, days }))
    if (refused !== null) return err(refused)
    const groupId = randomUUID()
    for (const target of targets.value) {
      await writeExtension(tx, ctx, { target, days, detail: { groupId } })
    }
    return ok(undefined)
  },
}
