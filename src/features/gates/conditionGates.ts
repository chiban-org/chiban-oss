import type { Tx } from '@/db/client'
import type { ApplicationContext } from '@/features/applications/context'
import type { CaseFactContext } from '@/features/lifecycle/facts/caseFacts'
import { describeUnmet } from '@/features/lifecycle/facts/describeUnmet'
import { evaluateCondition, loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { loadPack } from '@/features/packs/loadPack'
import type { GateRule, OnlyWhen, PackRule } from '@/features/packs/schema'
import { flattenConditions } from '@/features/packs/schema/factConditions'
import type { CivilDate } from '@/types/civilDate'
import { buildGateDefinition, type GateDefinition, type GateOutcome } from './registry'

function emptyBeforeMatching(condition: OnlyWhen, ctx: CaseFactContext): boolean {
  const linked = flattenConditions(condition).flatMap((c) => (c.fact === 'linked' ? [c] : []))
  return linked.length > 0 && linked.every((c) => !ctx.links.some((l) => l.kind === c.link))
}

async function conditionOutcome(
  tx: Tx,
  input: { app: ApplicationContext; condition: OnlyWhen; today: CivilDate },
  signal: AbortSignal,
): Promise<GateOutcome> {
  const { app, condition, today } = input
  const loaded = await loadFactContext(tx, { kind: 'application', id: app.id }, signal)
  const ctx: CaseFactContext = { ...loaded, today, moveOn: today }
  if (emptyBeforeMatching(condition, ctx)) return { status: 'pass', notApplicable: true }
  const unmet = (Array.isArray(condition) ? condition : [condition]).filter(
    (c) => !evaluateCondition(ctx, c),
  )
  if (unmet.length === 0) return { status: 'pass' }
  return { status: 'blocked', reason: unmet.map((c) => describeUnmet(c, ctx)).join(' ') }
}

function definitionOf(rule: GateRule & { condition: OnlyWhen }): GateDefinition {
  return buildGateDefinition(rule, (tx, app, today, signal) =>
    conditionOutcome(tx, { app, condition: rule.condition, today }, signal),
  )
}

function latestGateRules(rules: readonly PackRule[]): GateRule[] {
  const latest = new Map<string, GateRule>()
  for (const r of rules) {
    if (r.kind !== 'gate') continue
    const held = latest.get(r.key)
    if (held === undefined || r.version > held.version) latest.set(r.key, r)
  }
  return [...latest.values()]
}

export function conditionGateDefinitions(): GateDefinition[] {
  return latestGateRules(loadPack().rules).flatMap((r) =>
    r.condition === undefined ? [] : [definitionOf({ ...r, condition: r.condition })],
  )
}
