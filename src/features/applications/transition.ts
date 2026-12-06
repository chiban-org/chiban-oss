import { eq } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { applications } from '@/db/schema'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
import {
  CORE_STATE_CATEGORY,
  type CoreState,
  isTransitionAllowed,
} from '@/features/applications/states'
import {
  actorMayMove,
  isAllowedActor,
  needsBoardVote,
  needsStaffAcceptance,
} from '@/features/applications/transitionActor'
import {
  assessForTransition,
  runTransitionEffects,
} from '@/features/applications/transitionEffects'
import { heldClose, holdChecks } from '@/features/applications/transitionHold'
import type { AnyActor } from '@/features/audit/actorRef'
import { toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import { CLOSURE_GATE_KEY } from '@/features/gates/coreGates'
import { DOCUMENT_GATE_KEYS } from '@/features/gates/documentGates'
import { evaluateGates, type GateResult } from '@/features/gates/evaluateGates'
import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { queueForParties } from '@/features/notifications/queue'
import { hasFullRecordAccess } from '@/features/projects/access'
import { applyOutcomeSeries } from '@/features/records/assignments'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export interface TransitionInput {
  applicationId: string
  to: CoreState
  substep?: string
  expectedRowVersion: number
  onDate?: CivilDate
  closureReason?:
    | 'final_inspection_passed'
    | 'certificate_of_occupancy'
    | 'not_accepted_incomplete'
    | 'notice_costs_unpaid'
    | 'issuance'
    | 'revoked_on_appeal'
    | 'revoked_under_hold'
    | 'final_action'
    | 'revoked_on_review'
  cutover?: boolean
  boardVote?: boolean
  staffAcceptance?: boolean
  byOperationOfLaw?: true
  holdId?: string
}

export { actorMayMove, needsBoardVote }

export const CUTOVER_GATE_NOTE = 'Status carried from the prior system; gates not evaluated'

export type TransitionError =
  | 'forbidden'
  | 'invalid_transition'
  | 'stale_version'
  | 'fees_incomplete'
  | 'not_found'
  | 'parcel_held'
  | 'held_suspension'
  | { gateBlocked: GateResult[] }

export interface TransitionOutcome {
  state: CoreState
  substep: string | null
  rowVersion: number
  feesDeferred?: boolean
}

async function gateResultsFor(
  tx: Tx,
  app: ApplicationContext,
  input: TransitionInput,
  today: CivilDate,
  skipGates: boolean,
  signal: AbortSignal,
): Promise<GateResult[]> {
  if (skipGates || input.cutover === true || input.byOperationOfLaw === true) return []
  const results = await evaluateGates(tx, app, input.to, today, signal)
  const reason = input.closureReason
  if (reason === undefined || reason === 'final_action') return results
  const certificate = reason === 'certificate_of_occupancy'
  return results.filter(
    (g) => g.key !== CLOSURE_GATE_KEY && (certificate || g.key !== DOCUMENT_GATE_KEYS.closed),
  )
}

function notifiesParties(input: TransitionInput, from: CoreState): boolean {
  if (input.cutover === true || input.byOperationOfLaw === true) return false
  return input.to === 'denied' || (input.to === 'issued' && from !== 'suspended')
}

function defersFees(input: TransitionInput): boolean {
  return input.byOperationOfLaw === true && input.to === 'decided'
}

async function assessOrDefer(
  tx: Tx,
  actor: AnyActor,
  app: ApplicationContext,
  input: TransitionInput,
  signal: AbortSignal,
): Promise<Result<boolean, 'fees_incomplete'>> {
  const assessed = await assessForTransition(tx, actor, app, input.to, signal)
  if (assessed.ok) return ok(false)
  if (!defersFees(input)) return err(assessed.error)
  await auditDeferredFees(tx, actor, input.applicationId, signal)
  return ok(true)
}

async function auditDeferredFees(
  tx: Tx,
  actor: AnyActor,
  applicationId: string,
  signal: AbortSignal,
): Promise<void> {
  await writeAudit(
    tx,
    {
      actor: toAuditActor(actor),
      action: 'fees.assessment_deferred',
      entityType: 'application',
      entityId: applicationId,
      after: { stage: 'at_approval' },
    },
    signal,
  )
}

function coreTransitionRefused(app: ApplicationContext, to: CoreState): boolean {
  const portalDraftDeletion = app.state === PRE_FILING_STATE && to === 'withdrawn'
  if (app.lifecycleKey !== null && !portalDraftDeletion) return true
  return !isTransitionAllowed(app.state, to, app.typeBody.workflow)
}

export async function applyTransition(
  tx: Tx,
  actor: AnyActor,
  input: TransitionInput,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<TransitionOutcome, TransitionError>> {
  signal.throwIfAborted()
  await tx
    .select({ id: applications.id })
    .from(applications)
    .where(eq(applications.id, input.applicationId))
    .for('update')
  const app = await loadApplicationContext(tx, input.applicationId, signal)
  if (app === null) return err('not_found')
  if (app.rowVersion !== input.expectedRowVersion) return err('stale_version')
  if (coreTransitionRefused(app, input.to)) return err('invalid_transition')
  const today = input.onDate ?? (await townToday(tx, now, signal))
  const hold = await holdChecks(tx, app, input, signal)
  if (hold.issuanceHeld) return err('parcel_held')
  const results = await gateResultsFor(tx, app, input, today, hold.skipGates, signal)
  if (results.some((g) => g.effective === 'blocked')) return err({ gateBlocked: results })
  const assessed = await assessOrDefer(tx, actor, app, input, signal)
  if (!assessed.ok) return err(assessed.error)
  const feesDeferred = assessed.value
  const rowVersion = app.rowVersion + 1
  const stampsDecision = input.to === 'decided' || input.to === 'denied'
  await tx
    .update(applications)
    .set({
      state: input.to,
      stateCategory: CORE_STATE_CATEGORY[input.to],
      substep: null,
      rowVersion,
      updatedAt: new Date(),
      decidedOn: stampsDecision ? today : app.decidedOn,
      issuedOn: input.to === 'issued' ? (app.issuedOn ?? today) : app.issuedOn,
      ...(input.closureReason === undefined ? {} : { closureReason: input.closureReason }),
    })
    .where(eq(applications.id, input.applicationId))
  await runTransitionEffects(tx, app, input.to, today, signal, input.closureReason)
  if (notifiesParties(input, app.state)) {
    await queueForParties(
      tx,
      {
        event: input.to === 'denied' ? 'application_denied' : 'application_issued',
        applicationId: input.applicationId,
      },
      signal,
    )
  }
  if (input.to === 'withdrawn' || input.to === 'denied' || input.to === 'expired') {
    await applyOutcomeSeries(tx, input.applicationId, input.to, today, signal)
  }
  await writeAudit(
    tx,
    {
      actor: toAuditActor(actor),
      action: 'application.transition',
      entityType: 'application',
      entityId: input.applicationId,
      before: { state: app.state, substep: app.substep },
      after: {
        state: input.to,
        ...(input.cutover === true ? { note: CUTOVER_GATE_NOTE } : {}),
      },
    },
    signal,
  )
  return ok({
    state: input.to,
    substep: null,
    rowVersion,
    ...(feesDeferred ? { feesDeferred } : {}),
  })
}

export async function transitionApplication(
  tx: Tx,
  actor: AnyActor,
  input: TransitionInput,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<TransitionOutcome, TransitionError>> {
  if (input.to === 'submitted') return err('invalid_transition')
  const app = await loadApplicationContext(tx, input.applicationId, signal)
  if (app === null) return err('not_found')
  if (
    !(await isAllowedActor(
      tx,
      actor,
      app,
      input.to,
      {
        cutover: input.cutover === true,
        byOperationOfLaw: input.byOperationOfLaw === true,
        underHold: input.holdId !== undefined,
      },
      signal,
    ))
  ) {
    return err('forbidden')
  }
  if (await heldClose(tx, app, input, signal)) return err('held_suspension')
  if (needsBoardVote(app, input.to) && input.boardVote !== true) return err('invalid_transition')
  if (needsStaffAcceptance(app, input.to) && input.staffAcceptance !== true) {
    return err('invalid_transition')
  }
  return await applyTransition(tx, actor, input, signal, now)
}

export async function setSubstep(
  tx: Tx,
  actor: AnyActor,
  input: { applicationId: string; substep: string; expectedRowVersion: number },
  signal: AbortSignal,
): Promise<
  Result<TransitionOutcome, 'forbidden' | 'invalid_substep' | 'stale_version' | 'not_found'>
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
    (s) => s.state === app.state && s.key === input.substep,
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
  return ok({ state: app.state, substep: input.substep, rowVersion })
}
