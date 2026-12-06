import type { Tx } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import type { CoreState } from '@/features/applications/states'
import {
  type TransitionError,
  type TransitionInput,
  transitionApplication,
} from '@/features/applications/transition'
import type { AnyActor } from '@/features/audit/actorRef'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { type MovePurpose, PERSONLESS_PURPOSES } from '@/features/lifecycle/purposes'
import { caseTypeSettings } from '@/features/lifecycle/runner/caseSwitches'
import { resolvePurpose } from '@/features/lifecycle/runner/resolvePurpose'
import { runMove } from '@/features/lifecycle/runner/runMove'
import type { DeciderRef, MoveError } from '@/features/lifecycle/runner/types'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack } from '@/features/packs/loadPack'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { applicationPayload } from './applicationPayloads'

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

function moveActorOf(actor: AnyActor): string {
  if (actor.kind === 'system') return 'operation_of_law'
  return actor.kind === 'public' ? 'applicant' : 'official'
}

function deciderOf(actor: AnyActor, given: DeciderRef | undefined): DeciderRef {
  if (given !== undefined) return given
  if (actor.kind === 'system') return { kind: 'reserved', actor: 'operation_of_law' }
  if (actor.kind === 'public') return { kind: 'reserved', actor: 'applicant' }
  return { kind: 'person', userId: actor.userId }
}

function heldError(purpose: MovePurpose): ApplicationMoveError {
  return purpose === 'issue' ? 'parcel_held' : 'held_suspension'
}

async function moveCore(
  tx: Tx,
  actor: AnyActor,
  request: ApplicationMoveRequest,
  signal: AbortSignal,
  now: Date,
): Promise<Result<ApplicationMoveOutcome, ApplicationMoveError>> {
  const moved = await transitionApplication(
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
  row: { lifecycleKey: string; lifecycleVersion: number; state: string },
  signal: AbortSignal,
) {
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const settings = await caseTypeSettings(
    tx,
    { kind: 'application', id: request.applicationId },
    signal,
  )
  const options = {
    ...settings,
    ...(request.outcome === undefined ? {} : { outcome: request.outcome }),
  }
  const first = resolvePurpose(lifecycle, row.state, request.purpose, options)
  if (first.ok || first.error !== 'ambiguous_transition') return first
  return resolvePurpose(lifecycle, row.state, request.purpose, {
    ...options,
    actor: moveActorOf(actor),
  })
}

function kindInputOf(request: ApplicationMoveRequest) {
  return {
    ...(request.holdId === undefined ? {} : { holdId: request.holdId }),
    ...(request.cutover === undefined ? {} : { cutover: true }),
    ...(request.closureReason === undefined ? {} : { closureReason: request.closureReason }),
  }
}

async function moveRunner(
  tx: Tx,
  actor: AnyActor,
  request: ApplicationMoveRequest,
  run: { signal: AbortSignal; now: Date; state: string },
  transition: LifecycleTransition,
): Promise<Result<ApplicationMoveOutcome, ApplicationMoveError>> {
  const { signal, now } = run
  const ref: CaseRef = { kind: 'application', id: request.applicationId }
  const effectiveOn = request.effectiveOn ?? (await townToday(tx, now, signal))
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
      decidedBy: deciderOf(actor, request.decidedBy),
      recordedBy: actor,
      kindInput: kindInputOf(request),
    },
    signal,
    now,
  )
  if (!moved.ok) {
    return err(moved.error === 'blocked_by_hold' ? heldError(request.purpose) : moved.error)
  }
  const after = await loadApplicationContext(tx, ref.id, signal)
  return ok({
    state: moved.value.toState ?? run.state,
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
  if (row.lifecycleKey === null || row.lifecycleVersion === null) {
    return await moveCore(tx, actor, request, signal, now)
  }
  const pinned = { ...row, lifecycleKey: row.lifecycleKey, lifecycleVersion: row.lifecycleVersion }
  const resolved = await resolveMove(tx, actor, request, pinned, signal)
  if (!resolved.ok) return err(resolved.error)
  return await moveRunner(tx, actor, request, { signal, now, state: row.state }, resolved.value)
}
