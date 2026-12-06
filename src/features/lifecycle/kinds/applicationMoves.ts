import type { Tx } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import type { CoreState } from '@/features/applications/states'
import {
  applyTransition,
  type TransitionError,
  type TransitionInput,
  transitionApplication,
} from '@/features/applications/transition'
import type { AnyActor } from '@/features/audit/actorRef'
import { type CaseRef, PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { deciderFor } from '@/features/lifecycle/panel/moveDecider'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { type MovePurpose, PERSONLESS_PURPOSES } from '@/features/lifecycle/purposes'
import { caseTypeSettings } from '@/features/lifecycle/runner/caseSwitches'
import { resolvePurpose } from '@/features/lifecycle/runner/resolvePurpose'
import { runMove } from '@/features/lifecycle/runner/runMove'
import type { DeciderRef, MoveError } from '@/features/lifecycle/runner/types'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack } from '@/features/packs/loadPack'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { type ApplicationMoveInput, applicationPayload } from './applicationPayloads'
import { preflightRefusal } from './applicationPreflight'

export interface ApplicationMoveRequest {
  applicationId: string
  purpose: MovePurpose
  expectedRowVersion: number
  effectiveOn?: CivilDate
  outcome?: string
  payload?: Record<string, unknown>
  decidedBy?: DeciderRef
  holdId?: string
  cutover?: true
  engine?: true
  closureReason?: TransitionInput['closureReason']
  coreTarget: CoreState
}

export interface ApplicationMoveOutcome {
  state: string
  substep: string | null
  rowVersion: number
  feesDeferred?: true
}

export type ApplicationMoveError =
  | TransitionError
  | 'no_transition'
  | 'ambiguous_transition'
  | MoveError

const BOARD_VOTE_PURPOSES: readonly MovePurpose[] = ['accept', 'open_hearing']
const ENGINE_CORE_PURPOSES: readonly MovePurpose[] = ['suspend', 'resume']

function moveActorOf(actor: AnyActor): string {
  if (actor.kind === 'system') return 'operation_of_law'
  return actor.kind === 'public' ? 'applicant' : 'official'
}

async function decidedByOf(
  tx: Tx,
  actor: AnyActor,
  request: ApplicationMoveRequest,
  transition: LifecycleTransition,
): Promise<DeciderRef> {
  if (request.decidedBy !== undefined) return request.decidedBy
  if (actor.kind === 'system') return { kind: 'reserved', actor: 'operation_of_law' }
  if (actor.kind === 'public') return { kind: 'reserved', actor: 'applicant' }
  return await deciderFor(tx, actor, transition, request.payload)
}

function heldOr(error: ApplicationMoveError, purpose: MovePurpose): ApplicationMoveError {
  if (error !== 'blocked_by_hold') return error
  return purpose === 'issue' ? 'parcel_held' : 'held_suspension'
}

async function moveCore(
  tx: Tx,
  actor: AnyActor,
  request: ApplicationMoveRequest,
  signal: AbortSignal,
  now: Date,
): Promise<Result<ApplicationMoveOutcome, ApplicationMoveError>> {
  const engineOwned =
    request.engine === true ||
    (actor.kind === 'system' && ENGINE_CORE_PURPOSES.includes(request.purpose))
  const run = engineOwned ? applyTransition : transitionApplication
  const moved = await run(
    tx,
    actor,
    {
      applicationId: request.applicationId,
      to: request.coreTarget,
      expectedRowVersion: request.expectedRowVersion,
      ...(request.effectiveOn === undefined ? {} : { onDate: request.effectiveOn }),
      ...(request.closureReason === undefined ? {} : { closureReason: request.closureReason }),
      ...(request.cutover === undefined ? {} : { cutover: true }),
      ...(request.holdId === undefined ? {} : { holdId: request.holdId }),
      ...(BOARD_VOTE_PURPOSES.includes(request.purpose) ? { boardVote: true } : {}),
      ...(request.purpose === 'complete' ? { staffAcceptance: true } : {}),
      ...(actor.kind === 'system' && request.purpose !== 'expire'
        ? { byOperationOfLaw: true as const }
        : {}),
    },
    signal,
    now,
  )
  if (!moved.ok) return err(moved.error)
  const { feesDeferred, ...rest } = moved.value
  return ok({ ...rest, ...(feesDeferred === true ? { feesDeferred } : {}) })
}

async function resolveMove(
  tx: Tx,
  actor: AnyActor,
  request: ApplicationMoveRequest,
  planned: { lifecycle: Lifecycle; state: string },
  signal: AbortSignal,
) {
  const settings = await caseTypeSettings(
    tx,
    { kind: 'application', id: request.applicationId },
    signal,
  )
  const options = {
    ...settings,
    ...(request.outcome === undefined ? {} : { outcome: request.outcome }),
  }
  const first = resolvePurpose(planned.lifecycle, planned.state, request.purpose, options)
  if (first.ok || first.error !== 'ambiguous_transition') return first
  return resolvePurpose(planned.lifecycle, planned.state, request.purpose, {
    ...options,
    actor: moveActorOf(actor),
  })
}

function kindInputOf(request: ApplicationMoveRequest): ApplicationMoveInput {
  return {
    ...(request.holdId === undefined ? {} : { holdId: request.holdId }),
    ...(request.cutover === undefined ? {} : { cutover: true }),
    ...(request.closureReason === undefined ? {} : { closureReason: request.closureReason }),
  }
}

interface RunnerPlan {
  lifecycle: Lifecycle
  transition: LifecycleTransition
  state: string
  signal: AbortSignal
  now: Date
}

async function moveRunner(
  tx: Tx,
  actor: AnyActor,
  request: ApplicationMoveRequest,
  plan: RunnerPlan,
): Promise<Result<ApplicationMoveOutcome, ApplicationMoveError>> {
  const { signal, now, transition } = plan
  const ref: CaseRef = { kind: 'application', id: request.applicationId }
  const effectiveOn = request.effectiveOn ?? (await townToday(tx, now, signal))
  const decidedBy = await decidedByOf(tx, actor, request, transition)
  const kindInput = kindInputOf(request)
  const refused = await preflightRefusal(
    tx,
    { ...plan, ref, actor, decidedBy, effectiveOn, kindInput, outcome: request.outcome },
    signal,
  )
  if (refused !== null) return err(heldOr(refused, request.purpose))
  const moved = await runMove(
    tx,
    {
      case: ref,
      transitionKey: transition.key,
      expectedRowVersion: request.expectedRowVersion,
      payload: applicationPayload(transition, {
        effectiveOn,
        ...(request.outcome === undefined ? {} : { outcome: request.outcome }),
        ...(request.payload === undefined ? {} : { payload: request.payload }),
      }),
      effectiveOn,
      decidedBy,
      recordedBy: actor,
      kindInput,
    },
    signal,
    now,
  )
  if (!moved.ok) return err(heldOr(moved.error, request.purpose))
  const after = await loadApplicationContext(tx, ref.id, signal)
  return ok({
    state: moved.value.toState ?? plan.state,
    substep: after?.substep ?? null,
    rowVersion: moved.value.rowVersion,
  })
}

export async function moveApplication(
  tx: Tx,
  actor: AnyActor,
  request: ApplicationMoveRequest,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<ApplicationMoveOutcome, ApplicationMoveError>> {
  await lockClosuresShared(tx)
  if (actor.kind !== 'system' && PERSONLESS_PURPOSES.includes(request.purpose)) {
    return err('forbidden')
  }
  const row = await loadCaseRow(tx, { kind: 'application', id: request.applicationId })
  if (row === null) return err('not_found')
  const draftDiscarded = row.state === PRE_FILING_STATE && request.purpose === 'withdraw'
  if (row.lifecycleKey === null || row.lifecycleVersion === null || draftDiscarded) {
    return await moveCore(tx, actor, request, signal, now)
  }
  if (row.rowVersion !== request.expectedRowVersion) return err('stale_version')
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const resolved = await resolveMove(tx, actor, request, { lifecycle, state: row.state }, signal)
  if (!resolved.ok) return err(resolved.error)
  return await moveRunner(tx, actor, request, {
    lifecycle,
    transition: resolved.value,
    state: row.state,
    signal,
    now,
  })
}
