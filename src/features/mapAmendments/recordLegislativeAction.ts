import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
import { applications, legislativeActions, type RecommendationRow } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
import { emitFinalActionTaken } from '@/features/applications/finalAction'
import { liveFiredOutcome } from '@/features/applications/firedOutcomes'
import { addOutcomeNodeTx } from '@/features/applications/outcomeNodes'
import {
  setSubstep,
  type TransitionError,
  transitionApplication,
} from '@/features/applications/transition'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { legislativeBoardOf } from '@/features/boards/legislativeBoard'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { isAfterTownToday } from '@/features/town/today'
import { err, ok, type Result } from '@/types/result'
import {
  deadlineCheck,
  hasLegislativeAction,
  ownHearingCheck,
  requestCheck,
} from './legislativeActionChecks'
import {
  type ActionKind,
  actionProblem,
  classifyAction,
  isAdopting,
  type LegislativeActionError,
  type LegislativeActionInput,
} from './overrideCheck'
import { latestRecommendation } from './recommendationRows'
import { nodeOutcomeOfLegislative } from './recommendationTypes'
import { supersedeFiredOutcome } from './supersede'
import { transmittalOf } from './transmittal'

interface CheckedAction {
  recommendation: RecommendationRow
  kind: ActionKind
  late: boolean
  legislativeHearingId: string | null
}

async function lockForAction(
  tx: Tx,
  applicationId: string,
  signal: AbortSignal,
): Promise<Result<ApplicationContext, LegislativeActionError>> {
  await lockClosuresShared(tx)
  await tx
    .select({ id: applications.id })
    .from(applications)
    .where(eq(applications.id, applicationId))
    .for('update')
  const app = await loadApplicationContext(tx, applicationId, signal)
  if (app === null) return err('not_found')
  return legislativeBoardOf(app) === null ? err('not_a_map_amendment') : ok(app)
}

async function checkAction(
  tx: Tx,
  input: LegislativeActionInput,
): Promise<Result<CheckedAction, LegislativeActionError>> {
  const transmittal = await transmittalOf(tx, input.applicationId)
  const recommendation = await latestRecommendation(tx, input.applicationId)
  if (transmittal === null || recommendation === null || recommendation.result === 'tie') {
    return err('not_transmitted')
  }
  if (input.votedOn < transmittal.transmittedOn) return err('before_transmittal')
  if (await hasLegislativeAction(tx, input.applicationId)) return err('already_acted')
  const requested = await requestCheck(tx, input.applicationId, input.votedOn)
  if (!requested.ok) return requested
  const deadline = await deadlineCheck(tx, input, recommendation)
  if (!deadline.ok) return deadline
  const kind = classifyAction(
    {
      result: recommendation.result,
      noneReason: recommendation.noneReason,
      conditions: recommendation.conditions,
    },
    input,
  )
  const problem = actionProblem(kind, input)
  if (problem !== null) return err(problem)
  const hearing = await ownHearingCheck(tx, input)
  if (!hearing.ok) return hearing
  return ok({
    recommendation,
    kind,
    late: deadline.value.late,
    legislativeHearingId: hearing.value?.id ?? null,
  })
}

function movedError(error: TransitionError): LegislativeActionError {
  if (typeof error !== 'string') return error
  if (error === 'forbidden' || error === 'not_found' || error === 'fees_incomplete') return error
  return 'invalid_state'
}

async function moveToOutcome(
  tx: Tx,
  actor: Actor,
  app: ApplicationContext,
  input: LegislativeActionInput & { actionId: string },
  signal: AbortSignal,
): Promise<Result<number, LegislativeActionError>> {
  if ((await liveFiredOutcome(tx, app.id)) !== null) {
    const superseded = await supersedeFiredOutcome(
      tx,
      actor,
      {
        applicationId: app.id,
        to: isAdopting(input.result) ? 'decided' : 'denied',
        on: input.votedOn,
        metOn: input.votedOn,
        reference: { kind: 'legislative_action', id: input.actionId },
      },
      signal,
    )
    if (!superseded.ok) {
      const error = superseded.error
      return err(error === 'no_fired_outcome' ? 'invalid_state' : error)
    }
    return ok(superseded.value.rowVersion)
  }
  if (app.state !== 'under_review') return err('invalid_state')
  const moved = await transitionApplication(
    tx,
    actor,
    {
      applicationId: app.id,
      to: isAdopting(input.result) ? 'decided' : 'denied',
      expectedRowVersion: app.rowVersion,
      onDate: input.votedOn,
    },
    signal,
  )
  return moved.ok ? ok(moved.value.rowVersion) : err(movedError(moved.error))
}

async function writeAction(
  tx: Tx,
  actor: Actor,
  input: LegislativeActionInput & { actionId: string },
  checked: CheckedAction,
  signal: AbortSignal,
): Promise<string> {
  const [row] = await tx
    .insert(legislativeActions)
    .values({
      id: input.actionId,
      applicationId: input.applicationId,
      recommendationId: checked.recommendation.id,
      votedOn: input.votedOn,
      result: input.result,
      path: input.path,
      legislativeHearingId: checked.legislativeHearingId,
      conditions: input.conditions,
      findings: input.findings.trim() === '' ? null : input.findings.trim(),
      planFinding: input.planFinding,
      votesYes: input.votesYes,
      votesNo: input.votesNo,
      bodySize: input.bodySize,
      override: checked.kind.override,
      tieAdoption: checked.kind.tieAdoption,
      late: checked.late,
      recordedBy: actor.userId,
    })
    .returning({ id: legislativeActions.id })
  const outcome = nodeOutcomeOfLegislative(input.result)
  await addOutcomeNodeTx(
    tx,
    {
      kind: 'legislative_decision',
      applicationId: input.applicationId,
      occurredOn: input.votedOn,
      outcome,
      createdBy: actor.userId,
    },
    signal,
  )
  await emitFinalActionTaken(
    tx,
    { applicationId: input.applicationId, on: input.votedOn, outcome },
    signal,
  )
  return row?.id ?? ''
}

export async function recordLegislativeAction(
  db: Db,
  actor: Actor,
  input: LegislativeActionInput,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ actionId: string }, LegislativeActionError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'board.record', signal))) return err('forbidden')
  if (await isAfterTownToday(db, input.votedOn, now, signal)) return err('future_date')
  return await transactionResult<{ actionId: string }, LegislativeActionError>(db, async (tx) => {
    const locked = await lockForAction(tx, input.applicationId, signal)
    if (!locked.ok) return locked
    const checked = await checkAction(tx, input)
    if (!checked.ok) return checked
    const identified = { ...input, actionId: randomUUID() }
    const moved = await moveToOutcome(tx, actor, locked.value, identified, signal)
    if (!moved.ok) return moved
    const actionId = await writeAction(tx, actor, identified, checked.value, signal)
    if (isAdopting(input.result)) {
      await setSubstep(
        tx,
        actor,
        { applicationId: input.applicationId, substep: 'adopted', expectedRowVersion: moved.value },
        signal,
      )
    }
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'map_amendment.legislative_action',
        entityType: 'application',
        entityId: input.applicationId,
        after: { result: input.result, votedOn: input.votedOn, late: checked.value.late },
      },
      signal,
    )
    return ok({ actionId })
  })
}
