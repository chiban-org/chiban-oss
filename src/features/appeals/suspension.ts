import type { DbOrTx } from '@/db/client'
import { permitAppealOpen } from '@/features/appeals/permitAppeals'
import { holdSuspends } from '@/features/enforcement/holdReads'
import { type GateDefinition, registerGate } from '@/features/gates/registry'
import { loadPack, type Pack, ruleByKey } from '@/features/packs/loadPack'
import { packRoles } from '@/features/packs/roles'

const SUSPENDING_EFFECT: string = 'suspend_on_appeal_of_issuance'

export function appealSuspends(pack: Pack, bindings: ReadonlySet<string>): boolean {
  return pack.rules.some(
    (r) => r.kind === 'effect' && r.effect === SUSPENDING_EFFECT && bindings.has(r.key),
  )
}

export async function appealOpen(
  db: DbOrTx,
  applicationId: string,
  signal: AbortSignal,
): Promise<boolean> {
  signal.throwIfAborted()
  return await permitAppealOpen(db, applicationId)
}

export async function isSuspended(
  db: DbOrTx,
  applicationId: string,
  signal: AbortSignal,
): Promise<boolean> {
  return (
    (await appealOpen(db, applicationId, signal)) || (await holdSuspends(db, applicationId, signal))
  )
}

export function suspensionGateDefinitions(): GateDefinition[] {
  const roles = packRoles()
  const key = roles.rules.appealSuspension
  if (key === null || roles.holds.appealSuspension !== null) return []
  const effect = ruleByKey(loadPack(), key)
  return [
    {
      key: effect.key,
      label: effect.label,
      citation: effect.citation,
      kind: 'statutory',
      appliesTo: ['closed_approved'],
      boundBy: effect.key,
      evaluate: async (tx, app, _today, signal) =>
        (await appealOpen(tx, app.id, signal))
          ? { status: 'blocked', reason: `${effect.label}. Resolve the appeal first.` }
          : { status: 'pass' },
    },
  ]
}

for (const gate of suspensionGateDefinitions()) registerGate(gate)
