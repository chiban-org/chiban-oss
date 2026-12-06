import { eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { applications } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import type { AnyActor } from '@/features/audit/actorRef'
import { toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import { hasFullRecordAccess } from '@/features/projects/access'
import { err, ok, type Result } from '@/types/result'

export interface SubstepOutcome {
  state: string
  substep: string
  rowVersion: number
}

export async function setSubstep(
  tx: Tx,
  actor: AnyActor,
  input: { applicationId: string; substep: string; expectedRowVersion: number },
  signal: AbortSignal,
): Promise<
  Result<SubstepOutcome, 'forbidden' | 'invalid_substep' | 'stale_version' | 'not_found'>
> {
  signal.throwIfAborted()
  if (actor.kind === 'system' || !hasFullRecordAccess(actor)) return err('forbidden')
  await tx
    .select({ id: applications.id })
    .from(applications)
    .where(eq(applications.id, input.applicationId))
    .for('update')
  const app = await loadApplicationContext(tx, input.applicationId, signal)
  if (app === null) return err('not_found')
  if (app.rowVersion !== input.expectedRowVersion) return err('stale_version')
  const declared = app.typeBody.workflow.substeps.some(
    (s) => s.state === app.stateKey && s.key === input.substep,
  )
  if (!declared) return err('invalid_substep')
  const rowVersion = app.rowVersion + 1
  await tx
    .update(applications)
    .set({ substep: input.substep, rowVersion, updatedAt: new Date() })
    .where(eq(applications.id, input.applicationId))
  await writeAudit(
    tx,
    {
      actor: toAuditActor(actor),
      action: 'application.substep',
      entityType: 'application',
      entityId: input.applicationId,
      before: { substep: app.substep },
      after: { substep: input.substep },
    },
    signal,
  )
  return ok({ state: app.stateKey, substep: input.substep, rowVersion })
}
