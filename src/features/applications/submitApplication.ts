import { createHash } from 'node:crypto'
import { eq } from 'drizzle-orm'
import type { Db, DbOrTx, Tx } from '@/db/client'
import { applications, attestations } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { answerChanges } from '@/features/applications/amendChanges'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
import type { CoreState } from '@/features/applications/states'
import { applyTransition } from '@/features/applications/transition'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { getVersion } from '@/features/config/store'
import { holdBlocksApplication, holdsEnabled } from '@/features/enforcement/holdReads'
import type { FormBody } from '@/features/forms/formSchema'
import {
  extractFacts,
  type FieldError,
  type FieldValue,
  validateSubmission,
} from '@/features/forms/validateSubmission'
import type { GateResult } from '@/features/gates/evaluateGates'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { captureLocalOptions } from '@/features/localOptions/snapshot'
import { queueForParties } from '@/features/notifications/queue'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { hasFullRecordAccess, isActiveParty } from '@/features/projects/access'
import { captureSnapshot } from '@/features/snapshots/captureSnapshot'
import { getObjectStore, type ObjectStore } from '@/features/storage/objectStore'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export function attestationHash(statement: string): string {
  return createHash('sha256').update(statement).digest('hex')
}

export function paperAttestationStatement(attestationText: string, recordedBy: string): string {
  return `${attestationText}\n\nThe applicant signed this statement on paper. ${recordedBy} recorded the signed copy at the counter.`
}

function statementFor(
  attestationText: string,
  input: {
    attestation: { statementSha256: string }
    cutover?: { enteredBy: string }
    paperAttestation?: { recordedBy: string }
  },
): { statement: string; statementSha256: string } {
  if (input.cutover !== undefined) {
    const statement = `Entered from the prior system by ${input.cutover.enteredBy}`
    return { statement, statementSha256: attestationHash(statement) }
  }
  if (input.paperAttestation !== undefined) {
    const statement = paperAttestationStatement(attestationText, input.paperAttestation.recordedBy)
    return { statement, statementSha256: attestationHash(statement) }
  }
  return { statement: attestationText, statementSha256: input.attestation.statementSha256 }
}

async function mayUseAttestationRoute(
  db: DbOrTx,
  actor: Actor,
  input: { cutover?: unknown; paperAttestation?: unknown },
  signal: AbortSignal,
): Promise<boolean> {
  if (input.paperAttestation !== undefined && !hasFullRecordAccess(actor)) return false
  if (input.cutover === undefined) return true
  return await hasCapability(db, actor.userId, 'cutover.import', signal)
}

export type SubmitError =
  | 'forbidden'
  | 'attestation_mismatch'
  | 'invalid_transition'
  | 'not_found'
  | 'parcel_held'
  | { fieldErrors: FieldError[] }
  | { gateBlocked: GateResult[] }

async function mayEdit(db: DbOrTx, actor: Actor, projectId: string): Promise<boolean> {
  return hasFullRecordAccess(actor) || (await isActiveParty(db, actor.userId, projectId))
}

async function heldAfterLock(tx: Tx, applicationId: string, signal: AbortSignal) {
  if (!holdsEnabled()) return false
  await tx
    .select({ id: applications.id })
    .from(applications)
    .where(eq(applications.id, applicationId))
    .for('update')
  return await holdBlocksApplication(tx, applicationId, signal)
}

async function fileApplication(
  tx: Tx,
  actor: Actor,
  app: ApplicationContext,
  filing: { today: CivilDate; cutover: boolean },
  signal: AbortSignal,
  now: Date,
): Promise<Result<{ state: string }, SubmitError>> {
  if (app.lifecycleKey !== null) {
    const opened = await openCase(
      tx,
      actor,
      {
        case: { kind: 'application', id: app.id },
        onDate: filing.today,
        expectedRowVersion: app.rowVersion,
      },
      signal,
      now,
    )
    return opened.ok ? ok({ state: opened.value.state }) : err('invalid_transition')
  }
  const moved = await applyTransition(
    tx,
    actor,
    {
      applicationId: app.id,
      to: 'submitted',
      expectedRowVersion: app.rowVersion,
      onDate: filing.today,
      ...(filing.cutover ? { cutover: true } : {}),
    },
    signal,
    now,
  )
  if (!moved.ok) return err(typeof moved.error === 'object' ? moved.error : 'invalid_transition')
  return ok({ state: moved.value.state })
}

export async function submitApplication(
  db: DbOrTx,
  actor: Actor,
  input: {
    applicationId: string
    values: Record<string, unknown>
    attestation: { statementSha256: string }
    cutover?: { receivedDate: CivilDate; enteredBy: string }
    paperAttestation?: { recordedBy: string }
  },
  signal: AbortSignal,
  now: Date = new Date(),
  store: ObjectStore = getObjectStore(),
): Promise<Result<{ state: string }, SubmitError>> {
  signal.throwIfAborted()
  const app = await loadApplicationContext(db, input.applicationId, signal)
  if (app === null) return err('not_found')
  if (!(await mayEdit(db, actor, app.projectId))) return err('forbidden')
  if (app.state !== 'draft') return err('invalid_transition')
  const cutover = input.cutover
  if (cutover === undefined && (await holdBlocksApplication(db, app.id, signal))) {
    return err('parcel_held')
  }
  if (!(await mayUseAttestationRoute(db, actor, input, signal))) return err('forbidden')
  const { statement, statementSha256 } = statementFor(app.typeBody.attestationText, input)
  if (statementSha256 !== attestationHash(statement)) return err('attestation_mismatch')
  const form = await getVersion(db, app.pins.form, signal)
  const checked = validateSubmission(form?.body as FormBody, input.values, {
    asStaff: hasFullRecordAccess(actor),
  })
  if (!checked.ok) return err({ fieldErrors: checked.error })
  const formBody = form?.body as FormBody
  const staff = hasFullRecordAccess(actor)
  const values = staff
    ? checked.value.values
    : keepStaffOnlyValues(formBody, app.values, checked.value.values)
  const facts = staff ? checked.value.facts : extractFacts(formBody, values)
  return await transactionResult<{ state: string }, SubmitError>(db, async (tx) => {
    await lockClosuresShared(tx)
    if (cutover === undefined && (await heldAfterLock(tx, app.id, signal))) {
      return err('parcel_held')
    }
    const today = cutover?.receivedDate ?? (await townToday(tx, now, signal))
    await tx
      .update(applications)
      .set({ values, facts, receivedDate: today })
      .where(eq(applications.id, input.applicationId))
    await tx.insert(attestations).values({
      applicationId: input.applicationId,
      userId: actor.userId,
      statementText: statement,
      statementSha256,
    })
    await captureLocalOptions(tx, input.applicationId, signal)
    const moved = await fileApplication(
      tx,
      actor,
      app,
      { today, cutover: cutover !== undefined },
      signal,
      now,
    )
    if (!moved.ok) return err(moved.error)
    await captureSnapshot(tx, input.applicationId, 'submission', actor, signal, store, now)
    if (cutover === undefined) {
      await queueForParties(
        tx,
        { event: 'application_submitted', applicationId: input.applicationId },
        signal,
      )
    }
    return ok({ state: moved.value.state })
  })
}

const OPEN_FOR_APPLICANT: readonly CoreState[] = ['draft', 'submitted']
const OPEN_AFTER_REVIEW: readonly CoreState[] = ['under_review', 'decided', 'issued', 'suspended']

type AmendError = 'forbidden' | 'not_found' | 'not_amendable' | { fieldErrors: FieldError[] }

export async function amendPermission(
  tx: DbOrTx,
  actor: Actor,
  app: ApplicationContext,
  signal: AbortSignal,
): Promise<'ok' | 'forbidden' | 'not_amendable'> {
  const early = OPEN_FOR_APPLICANT.includes(app.state)
  if (!early && !OPEN_AFTER_REVIEW.includes(app.state)) return 'not_amendable'
  const permitted = early
    ? hasFullRecordAccess(actor) || (await isActiveParty(tx, actor.userId, app.projectId))
    : await hasCapability(tx, actor.userId, 'application.amend_after_review', signal)
  return permitted ? 'ok' : 'forbidden'
}

export function keepStaffOnlyValues(
  form: FormBody,
  existing: Record<string, FieldValue>,
  incoming: Record<string, FieldValue>,
): Record<string, FieldValue> {
  const merged = { ...incoming }
  for (const field of form.fields) {
    const kept = existing[field.key]
    if (field.staffOnly === true && kept !== undefined) merged[field.key] = kept
  }
  return merged
}

export async function amendApplication(
  db: Db,
  actor: Actor,
  input: { applicationId: string; values: Record<string, unknown> },
  signal: AbortSignal,
  store: ObjectStore = getObjectStore(),
): Promise<Result<void, AmendError>> {
  signal.throwIfAborted()
  return await transactionResult<void, AmendError>(db, async (tx) => {
    await tx
      .select({ id: applications.id })
      .from(applications)
      .where(eq(applications.id, input.applicationId))
      .for('update')
    const app = await loadApplicationContext(tx, input.applicationId, signal)
    if (app === null) return err('not_found')
    const verdict = await amendPermission(tx, actor, app, signal)
    if (verdict !== 'ok') return err(verdict)
    const form = await getVersion(tx, app.pins.form, signal)
    const formBody = form?.body as FormBody
    const asStaff = hasFullRecordAccess(actor)
    const checked = validateSubmission(formBody, input.values, { asStaff })
    if (!checked.ok) return err({ fieldErrors: checked.error })
    const values = asStaff
      ? checked.value.values
      : keepStaffOnlyValues(formBody, app.values, checked.value.values)
    await tx
      .update(applications)
      .set({
        values,
        facts: asStaff ? checked.value.facts : extractFacts(formBody, values),
        rowVersion: app.rowVersion + 1,
        updatedAt: new Date(),
      })
      .where(eq(applications.id, input.applicationId))
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'application.amend',
        entityType: 'application',
        entityId: input.applicationId,
        before: { values: app.values },
        after: { values, changes: answerChanges(formBody, app.values, values) },
      },
      signal,
    )
    if (app.state !== 'draft') {
      await captureSnapshot(tx, input.applicationId, 'amendment', actor, signal, store)
    }
    return ok(undefined)
  })
}
