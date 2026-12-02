import { eq } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
import { applications, legislativeActions, type RecommendationRow } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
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
import { startClocksFor } from '@/features/clocks/startClocks'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { isAfterTownToday } from '@/features/town/today'
import { err, ok, type Result } from '@/types/result'
import { deadlineCheck, hasLegislativeAction, ownHearingCheck } from './legislativeActionChecks'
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
  input: LegislativeActionInput,
  signal: AbortSignal,
): Promise<Result<number, LegislativeActionError>> {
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
  input: LegislativeActionInput,
  checked: CheckedAction,
  signal: AbortSignal,
): Promise<string> {
  const [row] = await tx
    .insert(legislativeActions)
    .values({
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
  await startClocksFor(
    tx,
    input.applicationId,
    'final_action_taken',
    input.votedOn,
    signal,
    undefined,
    undefined,
    { outcome },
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
    const moved = await moveToOutcome(tx, actor, locked.value, input, signal)
    if (!moved.ok) return moved
    const actionId = await writeAction(tx, actor, input, checked.value, signal)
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
