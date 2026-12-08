import { and, eq, inArray, or } from 'drizzle-orm'
import type { Db, DbOrTx, Tx } from '@/db/client'
import { applicationParcels, applications, developmentHolds, projects } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import {
  developmentCaseHoldOn,
  openDevelopmentCaseHolds,
  placeDevelopmentCaseHold,
} from '@/features/enforcement/caseHoldPermits'
import { applicationParcelIds, developmentHoldKind } from '@/features/enforcement/holdReads'
import { lastReturnToIssued } from '@/features/enforcement/holdSpans'
import {
  isIssuedApplication,
  isSuspendedApplication,
} from '@/features/lifecycle/applicationStanding'
import { transitionErrorOf } from '@/features/lifecycle/kinds/applicationErrors'
import { moveApplication } from '@/features/lifecycle/kinds/applicationMoves'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type HoldPermitError =
  | 'forbidden'
  | 'not_found'
  | 'after_released'
  | 'not_on_parcel'
  | 'not_issued'
  | 'before_placed'
  | 'before_reinstatement'
  | 'before_suspension'

interface HoldPermitInput {
  holdId: string
  applicationId: string
  actedOn: CivilDate
}

export interface HeldPermit {
  applicationId: string
  number: string
  suspended: boolean
  action: 'suspended' | null
  suspendable: boolean
}

function suspendableUnderHold(suspended: boolean, actedHere: boolean): boolean {
  return !suspended || !actedHere
}

export async function permitsOnHeldParcel(
  db: DbOrTx,
  hold: { holdId: string; parcelId: string },
  signal: AbortSignal,
): Promise<HeldPermit[]> {
  signal.throwIfAborted()
  const extra = db
    .select({ id: applicationParcels.applicationId })
    .from(applicationParcels)
    .where(eq(applicationParcels.parcelId, hold.parcelId))
  const rows = await db
    .select({
      id: applications.id,
      number: applications.number,
      stateCategory: applications.stateCategory,
    })
    .from(applications)
    .innerJoin(projects, eq(projects.id, applications.projectId))
    .where(
      and(
        eq(applications.stateCategory, 'active'),
        or(eq(projects.parcelId, hold.parcelId), inArray(applications.id, extra)),
      ),
    )
    .orderBy(applications.number)
  const heldHere = new Set(
    (await openDevelopmentCaseHolds(db, hold.holdId)).map((h) => h.applicationId),
  )
  const permits: HeldPermit[] = []
  for (const r of rows) {
    const actedHere = heldHere.has(r.id)
    const suspended = await isSuspendedApplication(db, r.id, r.stateCategory)
    permits.push({
      applicationId: r.id,
      number: r.number,
      suspended,
      action: actedHere ? 'suspended' : null,
      suspendable: suspendableUnderHold(suspended, actedHere),
    })
  }
  return permits
}

interface Checked {
  rowVersion: number
}

async function suspendedPermitCheck(
  tx: Tx,
  input: HoldPermitInput,
  app: ApplicationContext,
  revoking: boolean,
): Promise<Result<Checked, Exclude<HoldPermitError, 'forbidden'>>> {
  const held = await developmentCaseHoldOn(tx, app.id, input.holdId)
  if (revoking) {
    if (held === null) return err('not_issued')
    if (input.actedOn < held.placedOn) return err('before_suspension')
    return ok({ rowVersion: app.rowVersion })
  }
  return held === null ? ok({ rowVersion: app.rowVersion }) : err('not_issued')
}

async function checkPermit(
  tx: Tx,
  input: HoldPermitInput,
  revoking: boolean,
  signal: AbortSignal,
): Promise<Result<Checked, Exclude<HoldPermitError, 'forbidden'>>> {
  const [hold] = await tx
    .select()
    .from(developmentHolds)
    .where(eq(developmentHolds.id, input.holdId))
    .for('update')
  if (hold === undefined) return err('not_found')
  if (hold.releasedOn !== null) return err('after_released')
  if (input.actedOn < hold.placedOn) return err('before_placed')
  await tx
    .select({ id: applications.id })
    .from(applications)
    .where(eq(applications.id, input.applicationId))
    .for('update')
  const app = await loadApplicationContext(tx, input.applicationId, signal)
  if (app === null) return err('not_found')
  if (!(await applicationParcelIds(tx, app.id)).includes(hold.parcelId)) return err('not_on_parcel')
  const returned = await lastReturnToIssued(tx, app)
  if (returned !== null && input.actedOn < returned) return err('before_reinstatement')
  if (await isIssuedApplication(tx, app.id, app.stateCategory)) {
    return ok({ rowVersion: app.rowVersion })
  }
  if (!(await isSuspendedApplication(tx, app.id, app.stateCategory))) return err('not_issued')
  return await suspendedPermitCheck(tx, input, app, revoking)
}

type HoldAction = 'suspended' | 'revoked'

interface HoldMove {
  rowVersion: number
  signal: AbortSignal
  now: Date
}

async function movePermit(
  tx: Tx,
  actor: Actor,
  { action, ...input }: HoldPermitInput & { action: HoldAction },
  { rowVersion, signal, now }: HoldMove,
): Promise<Result<void, HoldPermitError>> {
  if (action === 'suspended') {
    const holdKind = developmentHoldKind()
    if (holdKind === null) return err('not_issued')
    return await placeDevelopmentCaseHold(tx, actor, { ...input, holdKind }, signal)
  }
  const moved = await moveApplication(
    tx,
    actor,
    {
      applicationId: input.applicationId,
      purpose: 'revoke',
      expectedRowVersion: rowVersion,
      effectiveOn: input.actedOn,
      holdId: input.holdId,
      closureReason: 'revoked_under_hold',
    },
    signal,
    now,
  )
  if (!moved.ok) {
    return err(transitionErrorOf(moved.error) === 'forbidden' ? 'forbidden' : 'not_issued')
  }
  return ok(undefined)
}

async function actUnderHold(
  db: Db,
  actor: Actor,
  { action, ...input }: HoldPermitInput & { action: HoldAction },
  { signal, now }: { signal: AbortSignal; now: Date },
): Promise<Result<void, HoldPermitError>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'enforcement.manage', signal)
  if (!allowed.ok) return err('forbidden')
  return await transactionResult<void, HoldPermitError>(db, async (tx) => {
    await lockClosuresShared(tx)
    const checked = await checkPermit(tx, input, action === 'revoked', signal)
    if (!checked.ok) return checked
    const move = { rowVersion: checked.value.rowVersion, signal, now }
    const moved = await movePermit(tx, actor, { ...input, action }, move)
    if (!moved.ok) return moved
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: action === 'suspended' ? 'application.hold_suspended' : 'application.hold_revoked',
        entityType: 'application',
        entityId: input.applicationId,
        after: { holdId: input.holdId, actedOn: input.actedOn },
      },
      signal,
    )
    return ok(undefined)
  })
}

export async function suspendPermitUnderHold(
  db: Db,
  actor: Actor,
  input: HoldPermitInput,
  signal: AbortSignal,
): Promise<Result<void, HoldPermitError>> {
  const now = new Date()
  return await actUnderHold(db, actor, { ...input, action: 'suspended' }, { signal, now })
}

export async function revokePermitUnderHold(
  db: Db,
  actor: Actor,
  input: HoldPermitInput,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, HoldPermitError>> {
  return await actUnderHold(db, actor, { ...input, action: 'revoked' }, { signal, now })
}
