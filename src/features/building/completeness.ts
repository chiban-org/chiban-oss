import { eq } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { applications } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { completenessCopy } from '@/features/applications/completenessStep'
import { loadApplicationContext } from '@/features/applications/context'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { mayMarkComplete } from '@/features/building/markCompleteAccess'
import type { GateResult } from '@/features/gates/evaluateGates'
import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { type AcceptanceError, acceptApplication } from '@/features/lifecycle/kinds/acceptance'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { isBuildingPermit } from '@/features/packs/roles'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export { mayMarkComplete }

type AcceptanceRefusal = 'forbidden' | 'invalid_state' | { gateBlocked: GateResult[] }

export type MarkCompleteError =
  | 'not_found'
  | 'not_submitted'
  | 'before_receipt'
  | 'future_date'
  | 'already_complete'
  | AcceptanceRefusal

function refusalOf(error: AcceptanceError): AcceptanceRefusal | 'not_found' | 'future_date' {
  if (typeof error === 'object') return error
  if (error === 'forbidden' || error === 'not_found' || error === 'future_date') return error
  return 'invalid_state'
}

async function auditMarkedComplete(
  tx: Tx,
  actor: Actor,
  before: CivilDate | null,
  input: { applicationId: string; completedDate: CivilDate },
  signal: AbortSignal,
): Promise<void> {
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: 'building.mark_complete',
      entityType: 'application',
      entityId: input.applicationId,
      before: { completedDate: before },
      after: { completedDate: input.completedDate },
    },
    signal,
  )
}

export async function markComplete(
  db: DbOrTx,
  actor: Actor,
  input: { applicationId: string; completedDate: CivilDate },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, MarkCompleteError>> {
  signal.throwIfAborted()
  if (!(await mayMarkComplete(db, actor, input.applicationId, signal))) return err('forbidden')
  return await transactionResult<void, MarkCompleteError>(db, async (tx) => {
    await lockClosuresShared(tx)
    await tx
      .select({ id: applications.id })
      .from(applications)
      .where(eq(applications.id, input.applicationId))
      .for('update')
    const app = await loadApplicationContext(tx, input.applicationId, signal)
    if (app === null) return err('not_found')
    if (app.stateKey === PRE_FILING_STATE || app.receivedDate === null) return err('not_submitted')
    if (app.completedDate !== null) return err('already_complete')
    if (input.completedDate < app.receivedDate) return err('before_receipt')
    const today = await townToday(tx, now, signal)
    if (input.completedDate > today) return err('future_date')
    const accepted = await acceptApplication(
      tx,
      actor,
      { applicationId: input.applicationId, completedOn: input.completedDate },
      signal,
      now,
    )
    if (!accepted.ok) return err(refusalOf(accepted.error))
    await auditMarkedComplete(tx, actor, app.completedDate, input, signal)
    return ok(undefined)
  })
}

export async function markedCompleteMessage(
  db: DbOrTx,
  applicationId: string,
  signal: AbortSignal,
): Promise<string> {
  const app = await loadApplicationContext(db, applicationId, signal)
  const classification = app?.typeBody.classification
  return completenessCopy({ isBuildingPermit: isBuildingPermit(classification), classification })
    .marked
}
