import { and, eq, isNull } from 'drizzle-orm'
import type { Db, DbOrTx, Tx } from '@/db/client'
import { appeals, applications } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import {
  type AppealInput,
  acceptsAppealOnCases,
  type FilingError,
  type ResolveError,
  recordOnAppealCase,
  resolveOnAppealCase,
} from '@/features/appeals/issuanceAppeal'
import { onAppealCases } from '@/features/appeals/permitAppeals'
import { appealOpen, appealSuspends } from '@/features/appeals/suspension'
import {
  lastReturnToIssued,
  pastHoldCovered,
  stopExerciseClocks,
  stoppedSince,
  tollStoppedClocks,
} from '@/features/appeals/suspensionClocks'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
import { lockApplication } from '@/features/applications/lockApplication'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import {
  classificationOfApplication,
  mayRecordAppealOn,
} from '@/features/authz/classificationScope'
import { effectiveBindings } from '@/features/config/bindings'
import { holdActedOnOrAfter, holdSuspends, holdsEnabled } from '@/features/enforcement/holdReads'
import {
  isIssuedApplication,
  isSuspendedApplication,
} from '@/features/lifecycle/applicationStanding'
import { moveApplication } from '@/features/lifecycle/kinds/applicationMoves'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack, type Pack, ruleByKey } from '@/features/packs/loadPack'
import { isAfterTownToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

const APPEALS_ACTOR = { kind: 'system', job: 'appeals' } as const

function appealsActor(actor: Actor, app: Pick<ApplicationContext, 'lifecycleKey'>) {
  return app.lifecycleKey === null ? actor : APPEALS_ACTOR
}

async function mayRecordAppeal(
  db: Db,
  actor: Actor,
  applicationId: string,
  signal: AbortSignal,
): Promise<boolean> {
  const classification = await classificationOfApplication(db, applicationId, signal)
  return await mayRecordAppealOn(db, actor, classification, signal)
}
type AppealOptions = { pack?: Pack; now?: Date }

export async function recordAppeal(
  db: Db,
  actor: Actor,
  input: AppealInput,
  signal: AbortSignal,
  { pack = loadPack(), now = new Date() }: AppealOptions = {},
): Promise<Result<void, 'forbidden' | FilingError | 'future_date'>> {
  signal.throwIfAborted()
  if (!(await mayRecordAppeal(db, actor, input.applicationId, signal))) return err('forbidden')
  if (await isAfterTownToday(db, input.filedOn, now, signal)) return err('future_date')
  return await transactionResult(db, async (tx) => {
    await lockClosuresShared(tx)
    return await recordAppealAuthorizedByCaller(tx, actor, input, signal, pack, now)
  })
}

export async function acceptsIssuanceAppeal(
  tx: DbOrTx,
  app: Pick<ApplicationContext, 'id' | 'stateCategory'>,
  signal: AbortSignal,
): Promise<boolean> {
  if (onAppealCases()) return await acceptsAppealOnCases(tx, app)
  if (await isIssuedApplication(tx, app.id, app.stateCategory)) return true
  return (
    (await isSuspendedApplication(tx, app.id, app.stateCategory)) &&
    (await holdSuspends(tx, app.id, signal)) &&
    !(await appealOpen(tx, app.id, signal))
  )
}

async function filingTarget(
  tx: Tx,
  input: AppealInput,
  signal: AbortSignal,
): Promise<Result<{ app: ApplicationContext; held: boolean }, FilingError>> {
  const holds = holdsEnabled()
  if (holds) {
    await tx
      .select({ id: applications.id })
      .from(applications)
      .where(eq(applications.id, input.applicationId))
      .for('update')
  }
  const app = await loadApplicationContext(tx, input.applicationId, signal)
  if (app === null) return err('not_issued')
  if (!(await acceptsIssuanceAppeal(tx, app, signal))) return err('not_issued')
  const held = await isSuspendedApplication(tx, app.id, app.stateCategory)
  const returned = holds ? await lastReturnToIssued(tx, app) : null
  if (returned !== null && input.filedOn < returned) {
    const during = await pastHoldCovered(tx, app.id, input.filedOn)
    return err(during ? 'filed_during_hold' : 'before_reinstatement')
  }
  return ok({ app, held })
}

export async function recordAppealAuthorizedByCaller(
  tx: Tx,
  actor: Actor,
  input: AppealInput,
  signal: AbortSignal,
  pack: Pack = loadPack(),
  now: Date = new Date(),
): Promise<Result<void, FilingError>> {
  signal.throwIfAborted()
  if (onAppealCases()) return await recordOnAppealCase(tx, actor, input, { signal, now })
  const target = await filingTarget(tx, input, signal)
  if (!target.ok) return target
  const { app, held } = target.value
  const suspends = appealSuspends(pack, new Set(effectiveBindings(app.typeBody, pack)))
  if (suspends && !held) {
    const moved = await moveApplication(
      tx,
      appealsActor(actor, app),
      {
        applicationId: input.applicationId,
        purpose: 'suspend',
        expectedRowVersion: app.rowVersion,
        effectiveOn: input.filedOn,
      },
      signal,
      now,
    )
    if (!moved.ok) return err('not_issued')
  }
  await tx.insert(appeals).values({
    applicationId: input.applicationId,
    kind: 'appeal_of_issuance',
    filedOn: input.filedOn,
    appellantName: input.appellantName,
    recordedBy: actor.userId,
  })
  if (suspends && !held) await stopExerciseClocks(tx, input.applicationId)
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: 'appeal.record',
      entityType: 'application',
      entityId: input.applicationId,
      after: { filedOn: input.filedOn, appellantName: input.appellantName },
    },
    signal,
  )
  return ok(undefined)
}

async function moveOnResolution(
  tx: Tx,
  move: {
    actor: Actor
    app: ApplicationContext
    input: { applicationId: string; resolvedOn: CivilDate }
    to: 'issued' | 'closed'
  },
  signal: AbortSignal,
  now: Date,
) {
  const { actor, app, input, to } = move
  const resuming = to === 'issued'
  return await moveApplication(
    tx,
    appealsActor(actor, app),
    {
      applicationId: input.applicationId,
      purpose: resuming ? 'resume' : 'revoke',
      expectedRowVersion: app.rowVersion,
      effectiveOn: input.resolvedOn,
      ...(resuming ? {} : { closureReason: 'revoked_on_appeal' as const }),
    },
    signal,
    now,
  )
}

async function revokesIssuedPin(
  tx: DbOrTx,
  app: ApplicationContext,
  outcome: string,
): Promise<boolean> {
  return (
    app.lifecycleKey !== null &&
    outcome === 'permit_revoked' &&
    (await isIssuedApplication(tx, app.id, app.stateCategory))
  )
}

export async function resolveAppeal(
  db: Db,
  actor: Actor,
  input: {
    applicationId: string
    resolvedOn: CivilDate
    outcome: 'permit_upheld' | 'permit_revoked'
  },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, ResolveError>> {
  signal.throwIfAborted()
  if (!(await mayRecordAppeal(db, actor, input.applicationId, signal))) return err('forbidden')
  if (await isAfterTownToday(db, input.resolvedOn, now, signal)) return err('future_date')
  return await transactionResult<void, ResolveError>(db, async (tx) => {
    await lockClosuresShared(tx)
    if (onAppealCases()) return await resolveOnAppealCase(tx, actor, input, { signal, now })
    if (holdsEnabled()) await lockApplication(tx, input.applicationId)
    const [open] = await tx
      .select()
      .from(appeals)
      .where(
        and(
          eq(appeals.applicationId, input.applicationId),
          isNull(appeals.lifecycleKey),
          isNull(appeals.resolvedOn),
        ),
      )
    if (open === undefined) return err('no_open_appeal')
    if (input.resolvedOn < open.filedOn) return err('before_filing')
    if (await holdActedOnOrAfter(tx, input.applicationId, input.resolvedOn, signal)) {
      return err('before_hold')
    }
    const app = await loadApplicationContext(tx, input.applicationId, signal)
    if (app === null) return err('not_suspended')
    await tx
      .update(appeals)
      .set({ resolvedOn: input.resolvedOn, outcome: input.outcome, resolvedBy: actor.userId })
      .where(eq(appeals.id, open.id))
    const suspended = await isSuspendedApplication(tx, app.id, app.stateCategory)
    if (!suspended && !(await revokesIssuedPin(tx, app, input.outcome))) return ok(undefined)
    const to = input.outcome === 'permit_upheld' ? 'issued' : 'closed'
    const held = to === 'issued' && (await holdSuspends(tx, app.id, signal))
    if (!held) {
      const moved = await moveOnResolution(tx, { actor, app, input, to }, signal, now)
      if (!moved.ok) return err('not_suspended')
    }
    if (input.outcome !== 'permit_revoked' && !held) {
      const from = await stoppedSince(tx, app, open.filedOn as CivilDate)
      await tollStoppedClocks(
        tx,
        actor,
        { applicationId: input.applicationId, from, to: input.resolvedOn },
        signal,
      )
    }
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'appeal.resolve',
        entityType: 'application',
        entityId: input.applicationId,
        after: { outcome: input.outcome, resolvedOn: input.resolvedOn },
      },
      signal,
    )
    return ok(undefined)
  })
}
