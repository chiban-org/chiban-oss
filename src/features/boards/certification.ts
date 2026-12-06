import { and, desc, eq, inArray, lt } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
import { applications, clocks, selectmenCertifications } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
import { emitFinalActionTaken } from '@/features/applications/finalAction'
import { recordFiredOutcome } from '@/features/applications/firedOutcomes'
import {
  setSubstep,
  type TransitionInput,
  transitionApplication,
} from '@/features/applications/transition'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { recordPinnedCertification } from '@/features/boards/pinnedCertification'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { clockOperationOfLawEffects } from '@/features/clocks/operationOfLawRule'
import type { GateResult } from '@/features/gates/evaluateGates'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { isAfterTownToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type CertificationError =
  | 'forbidden'
  | 'not_found'
  | 'not_under_review'
  | 'clock_not_overdue'
  | 'invalid_state'
  | 'future_date'
  | { gateBlocked: GateResult[] }

async function certify(
  tx: Tx,
  actor: Actor,
  app: ApplicationContext,
  decidedOn: CivilDate,
  resultState: TransitionInput['to'],
  signal: AbortSignal,
): Promise<Result<void, CertificationError>> {
  const moved = await transitionApplication(
    tx,
    actor,
    {
      applicationId: app.id,
      to: resultState,
      expectedRowVersion: app.rowVersion,
      onDate: decidedOn,
    },
    signal,
  )
  if (!moved.ok) {
    if (typeof moved.error !== 'string') return err(moved.error)
    return err(
      moved.error === 'forbidden' || moved.error === 'not_found' ? moved.error : 'invalid_state',
    )
  }
  const stepped = await setSubstep(
    tx,
    actor,
    {
      applicationId: app.id,
      substep: 'certified_by_selectmen',
      expectedRowVersion: moved.value.rowVersion,
    },
    signal,
  )
  return stepped.ok ? ok(undefined) : err('invalid_state')
}

async function recordCertificationRow(
  tx: Tx,
  actor: Actor,
  input: {
    applicationId: string
    requestedOn: CivilDate
    outcome: 'pending' | 'certified' | 'refused'
  },
  decidedOn: CivilDate,
  signal: AbortSignal,
): Promise<void> {
  await tx.insert(selectmenCertifications).values({
    applicationId: input.applicationId,
    requestedOn: input.requestedOn,
    outcome: input.outcome,
    decidedOn: input.outcome === 'certified' ? decidedOn : null,
    recordedBy: actor.userId,
  })
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: `board.certification.${input.outcome}`,
      entityType: 'application',
      entityId: input.applicationId,
      after: {
        requestedOn: input.requestedOn,
        decidedOn: input.outcome === 'certified' ? decidedOn : null,
      },
    },
    signal,
  )
}

export async function recordSelectmenCertification(
  db: Db,
  actor: Actor,
  input: {
    applicationId: string
    requestedOn: CivilDate
    outcome: 'pending' | 'certified' | 'refused'
    decidedOn?: CivilDate
  },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, CertificationError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  return await transactionResult<void, CertificationError>(db, async (tx) => {
    await lockClosuresShared(tx)
    await tx
      .select({ id: applications.id })
      .from(applications)
      .where(eq(applications.id, input.applicationId))
      .for('update')
    const app = await loadApplicationContext(tx, input.applicationId, signal)
    if (app === null) return err('not_found')
    if (app.lifecycleKey !== null) {
      const decidedOn = input.decidedOn ?? input.requestedOn
      if (await isAfterTownToday(tx, decidedOn, now, signal)) return err('future_date')
      const pinned = await recordPinnedCertification(
        tx,
        actor,
        app,
        { requestedOn: input.requestedOn, outcome: input.outcome, decidedOn },
        { signal, now },
      )
      if (!pinned.ok) return pinned
      await recordCertificationRow(tx, actor, input, decidedOn, signal)
      return ok(undefined)
    }
    if (app.stateCategory !== 'open') return err('not_under_review')
    const overdueClocks = await tx
      .select({
        ruleKey: clocks.ruleKey,
        ruleVersion: clocks.ruleVersion,
        currentDue: clocks.currentDue,
      })
      .from(clocks)
      .where(
        and(
          clocksOfApplication(app.id),
          inArray(clocks.status, ['running', 'overdue']),
          lt(clocks.currentDue, input.requestedOn),
        ),
      )
      .orderBy(desc(clocks.createdAt))
    const offering = overdueClocks
      .map((clock) => ({ clock, effects: clockOperationOfLawEffects(clock) }))
      .find((c) => c.effects?.offersRequest === true)
    const resultState = offering?.effects?.resultState ?? null
    if (offering?.effects == null || resultState === null) return err('clock_not_overdue')
    const { clock: overdue, effects } = offering
    const decidedOn = input.decidedOn ?? input.requestedOn
    if (input.outcome === 'certified') {
      const certified = await certify(tx, actor, app, decidedOn, resultState, signal)
      if (!certified.ok) return certified
      await recordFiredOutcome(tx, {
        applicationId: app.id,
        ruleKey: overdue.ruleKey,
        ruleVersion: overdue.ruleVersion,
        trigger: 'on_request',
        result: effects.result,
        dueOn: overdue.currentDue as CivilDate,
        firedOn: decidedOn,
      })
      await emitFinalActionTaken(
        tx,
        { applicationId: app.id, on: decidedOn, outcome: 'approved' },
        signal,
      )
    }
    await recordCertificationRow(tx, actor, input, decidedOn, signal)
    return ok(undefined)
  })
}
