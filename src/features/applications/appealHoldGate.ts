import type { DbOrTx, Tx } from '@/db/client'
import { permitAppealOpen } from '@/features/appeals/permitAppeals'
import { effectiveBindings } from '@/features/config/bindings'
import { evaluateGates, type GateResult } from '@/features/gates/evaluateGates'
import { gateDetail } from '@/features/gates/gateDetail'
import type { BlockedMove } from '@/features/lifecycle/blockedMoves'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { packRoles } from '@/features/packs/roles'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import type { CivilDate } from '@/types/civilDate'
import type { ApplicationContext } from './context'

function heldAppealRule(app: ApplicationContext): string | null {
  const roles = packRoles()
  const key = roles.rules.appealSuspension
  if (key === null || roles.holds.appealSuspension === null) return null
  return effectiveBindings(app.typeBody, loadPack()).includes(key) ? key : null
}

export async function appealHoldGate(
  db: DbOrTx,
  app: ApplicationContext,
  to: StateCategory,
): Promise<GateResult | null> {
  const key = to === 'closed_approved' ? heldAppealRule(app) : null
  if (key === null) return null
  const effect = ruleByKey(loadPack(), key)
  const open = await permitAppealOpen(db, app.id)
  return {
    key,
    label: effect.label,
    citation: effect.citation,
    kind: 'statutory',
    outcome: open
      ? { status: 'blocked', reason: `${effect.label}. Resolve the appeal first.` }
      : { status: 'pass' },
    override: null,
    effective: open ? 'blocked' : 'pass',
  }
}

export async function gatesShown(
  tx: Tx,
  entry: { app: ApplicationContext; to: StateCategory; today: CivilDate },
  signal: AbortSignal,
): Promise<GateResult[]> {
  const { app, to, today } = entry
  const gates = await evaluateGates(tx, app, to, today, signal)
  const held = await appealHoldGate(tx, app, to)
  return held === null ? gates : [...gates, held]
}

export function withoutShownReasons(
  blocked: BlockedMove[],
  gates: ReadonlyMap<string, readonly GateResult[]>,
): BlockedMove[] {
  return blocked.map((move) => {
    const shown = new Set(
      (gates.get(move.transitionKey) ?? []).flatMap((g) =>
        g.outcome.status === 'pass' ? [] : [g.outcome.reason],
      ),
    )
    return { ...move, reasons: move.reasons.filter((r) => !shown.has(r)) }
  })
}

export async function appealHintWording(
  db: DbOrTx,
  app: ApplicationContext,
): Promise<(hint: string) => string> {
  const gate = await appealHoldGate(db, app, 'closed_approved')
  if (gate === null || gate.outcome.status === 'pass') return (hint) => hint
  const { reason } = gate.outcome
  const detail = gateDetail(gate.label, reason)
  return (hint) => (hint === reason ? detail : hint)
}
