import { eq } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { applications } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { completenessCopy } from '@/features/applications/completenessStep'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
import { setSubstep, transitionApplication } from '@/features/applications/transition'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import {
  classificationOfApplication,
  mayActOnClassification,
} from '@/features/authz/classificationScope'
import { acceptanceOf } from '@/features/boards/acceptanceStep'
import { declaresSubstep } from '@/features/boards/boardOf'
import { keysSatisfiedByCompletion } from '@/features/clocks/ruleEngine'
import { markClockMet, startClocksFor } from '@/features/clocks/startClocks'
import type { GateResult } from '@/features/gates/evaluateGates'
import { type AcceptanceError, acceptApplication } from '@/features/lifecycle/kinds/acceptance'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack } from '@/features/packs/loadPack'
import { isBuildingPermit } from '@/features/packs/roles'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

type AcceptanceRefusal = 'forbidden' | 'invalid_state' | { gateBlocked: GateResult[] }

export type MarkCompleteError =
  | 'not_found'
  | 'not_submitted'
  | 'before_receipt'
  | 'future_date'
  | 'already_complete'
  | AcceptanceRefusal

function acceptsOnStaffCompleteness(classificationKey: string | undefined): boolean {
  return (
    acceptanceOf(loadPack().classifications.find((c) => c.key === classificationKey)) === 'staff'
  )
}

export async function mayMarkComplete(
  db: DbOrTx,
  actor: Actor,
  applicationId: string,
  signal: AbortSignal,
): Promise<boolean> {
  const context = await loadApplicationContext(db, applicationId, signal)
  if (acceptsOnStaffCompleteness(context?.typeBody.classification)) {
    return await hasCapability(db, actor.userId, 'board.record', signal)
  }
  if (await hasCapability(db, actor.userId, 'application.manage', signal)) return true
  const classification = await classificationOfApplication(db, applicationId, signal)
  return await mayActOnClassification(db, actor, 'permit.issue', classification, signal)
}

async function acceptOnCompleteness(
  tx: Tx,
  actor: Actor,
  app: ApplicationContext,
  completedDate: CivilDate,
  signal: AbortSignal,
): Promise<Result<void, AcceptanceRefusal>> {
  if (app.state !== 'submitted' || !acceptsOnStaffCompleteness(app.typeBody.classification)) {
    return ok(undefined)
  }
  const moved = await transitionApplication(
    tx,
    actor,
    {
      applicationId: app.id,
      to: 'under_review',
      expectedRowVersion: app.rowVersion,
      onDate: completedDate,
      staffAcceptance: true,
    },
    signal,
  )
  if (!moved.ok) {
    const error = moved.error
    if (typeof error !== 'string') return err(error)
    return err(error === 'forbidden' ? error : 'invalid_state')
  }
  if (!declaresSubstep(app, 'under_review', 'hearing')) return ok(undefined)
  const stepped = await setSubstep(
    tx,
    actor,
    { applicationId: app.id, substep: 'hearing', expectedRowVersion: moved.value.rowVersion },
    signal,
  )
  return stepped.ok ? ok(undefined) : err('invalid_state')
}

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
    if (app.state === 'draft' || app.receivedDate === null) return err('not_submitted')
    if (app.completedDate !== null) return err('already_complete')
    if (input.completedDate < app.receivedDate) return err('before_receipt')
    const today = await townToday(tx, now, signal)
    if (input.completedDate > today) return err('future_date')
    if (app.lifecycleKey !== null) {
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
    }
    await tx
      .update(applications)
      .set({ completedDate: input.completedDate, updatedAt: new Date() })
      .where(eq(applications.id, input.applicationId))
    const accepted = await acceptOnCompleteness(tx, actor, app, input.completedDate, signal)
    if (!accepted.ok) return accepted
    await startClocksFor(
      tx,
      input.applicationId,
      'application_completed',
      input.completedDate,
      signal,
    )
    for (const key of keysSatisfiedByCompletion(loadPack().rules)) {
      await markClockMet(tx, input.applicationId, key, input.completedDate, signal)
    }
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
