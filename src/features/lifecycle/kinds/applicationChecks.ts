import type { DbOrTx, Tx } from '@/db/client'
import {
  CLOSURES_ENDING_REVIEW,
  CLOSURES_REVOKING_APPROVAL,
} from '@/features/applications/closureReasons'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
import { mayManageApplication } from '@/features/applications/plumbingOwner'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { mayActOnClassification } from '@/features/authz/classificationScope'
import { boardOfApplication } from '@/features/boards/boardOf'
import { mayCompleteApplication } from '@/features/building/markCompleteAccess'
import { holdBlocksApplication, holdSuspends } from '@/features/enforcement/holdReads'
import { gatesForClosureReason } from '@/features/gates/closureFilter'
import { evaluateGates, type GateResult } from '@/features/gates/evaluateGates'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import type { MoveError } from '@/features/lifecycle/runner/types'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { err, ok, type Result } from '@/types/result'
import { type ApplicationMoveInput, applicationMoveInput } from './applicationPayloads'
import type { PendingMove } from './registry'

export type PreflightError = 'forbidden' | 'blocked_by_hold' | { gateBlocked: GateResult[] }

const BOARD_RECORDED: readonly MovePurpose[] = ['accept', 'open_hearing', 'request_certification']
const MANAGED: readonly MovePurpose[] = ['withdraw']
const GATE_SKIPPING: readonly MovePurpose[] = ['resume', 'suspend']
const HOLD_PURPOSES: readonly MovePurpose[] = ['suspend', 'resume', 'close', 'revoke']

export interface PurposeRecording {
  transition: LifecycleTransition
  kindInput: unknown
  app: ApplicationContext
}

function closureReasonMissing(
  purpose: MovePurpose,
  app: ApplicationContext,
  input: ApplicationMoveInput,
): boolean {
  const reason = input.closureReason ?? ''
  if (purpose === 'revoke') return !CLOSURES_REVOKING_APPROVAL.includes(reason)
  return (
    purpose === 'refuse' &&
    app.stateCategory !== 'intake' &&
    !CLOSURES_ENDING_REVIEW.includes(reason)
  )
}

async function staffMayRecordUnpurposed(
  db: DbOrTx,
  actor: Actor,
  recording: PurposeRecording,
  signal: AbortSignal,
): Promise<boolean> {
  if (recording.transition.action.type !== 'completeness') return true
  return await mayCompleteApplication(db, actor, recording.app, signal)
}

export async function staffMayRecordPurpose(
  db: DbOrTx,
  actor: Actor,
  recording: PurposeRecording,
  signal: AbortSignal,
): Promise<boolean> {
  const { app } = recording
  const input = applicationMoveInput(recording.kindInput)
  const purpose = recording.transition.purpose
  if (purpose === undefined) return await staffMayRecordUnpurposed(db, actor, recording, signal)
  const classification = app.typeBody.classification
  const may = (capability: 'permit.issue' | 'inspection.record') =>
    mayActOnClassification(db, actor, capability, classification, signal)
  const can = (capability: 'board.record' | 'enforcement.manage' | 'application.manage') =>
    hasCapability(db, actor.userId, capability, signal)
  if (input.cutover === true) return await hasCapability(db, actor.userId, 'cutover.import', signal)
  if (closureReasonMissing(purpose, app, input)) return false
  const underHold = input.holdId !== undefined && HOLD_PURPOSES.includes(purpose)
  if (underHold) return await can('enforcement.manage')
  if (BOARD_RECORDED.includes(purpose)) return await can('board.record')
  if (MANAGED.includes(purpose)) return await can('application.manage')
  switch (purpose) {
    case 'decide':
    case 'refuse':
      return boardOfApplication(app) === null
        ? await may('permit.issue')
        : await can('board.record')
    case 'issue':
    case 'revoke':
      return await may('permit.issue')
    case 'close':
      return (await may('permit.issue')) || (await may('inspection.record'))
    case 'complete':
      if (recording.transition.action.type !== 'completeness') {
        return boardOfApplication(app) === null
          ? await mayManageApplication(db, actor, classification, signal)
          : await can('board.record')
      }
      return (await can('board.record')) || (await mayCompleteApplication(db, actor, app, signal))
    case 'notify_incomplete':
      return (
        (await can('application.manage')) || (await mayCompleteApplication(db, actor, app, signal))
      )
    case 'accept':
    case 'expire':
    case 'open_hearing':
    case 'overturn':
    case 'request_certification':
    case 'resume':
    case 'suspend':
    case 'uphold':
    case 'withdraw':
      return false
  }
}

export async function staffMayList(
  db: DbOrTx,
  actor: Actor,
  listed: { ref: CaseRef; transition: LifecycleTransition },
  signal: AbortSignal,
): Promise<boolean> {
  const { ref, transition } = listed
  const app = await loadApplicationContext(db, ref.id, signal)
  if (app === null) return false
  return await staffMayRecordPurpose(db, actor, { transition, kindInput: null, app }, signal)
}

function enteredBySuspend(move: PendingMove): boolean {
  return move.lifecycle.transitions.some(
    (t) =>
      t.purpose === 'suspend' &&
      t.to !== undefined &&
      Object.values(typeof t.to === 'string' ? { to: t.to } : t.to).includes(move.fromState),
  )
}

async function holdRefuses(
  tx: Tx,
  move: PendingMove,
  input: ApplicationMoveInput,
  signal: AbortSignal,
): Promise<boolean> {
  const purpose = move.transition.purpose
  if (input.cutover === true) return false
  if (purpose === 'issue' && move.toCategory === 'active') {
    return await holdBlocksApplication(tx, move.case.id, signal)
  }
  const heldClose = purpose === 'close' && input.holdId === undefined && enteredBySuspend(move)
  return heldClose && (await holdSuspends(tx, move.case.id, signal))
}

function systemMayRecord(purpose: MovePurpose | undefined, input: ApplicationMoveInput): boolean {
  return purpose !== 'revoke' || input.closureReason === 'revoked_on_appeal'
}

export function transitionSkipsGates(t: LifecycleTransition): boolean {
  return (
    t.operationOfLaw !== undefined ||
    t.reopens === true ||
    (t.purpose !== undefined && GATE_SKIPPING.includes(t.purpose))
  )
}

function gatesSkipped(move: PendingMove, input: ApplicationMoveInput): boolean {
  const purpose = move.transition.purpose
  const holdMove =
    input.holdId !== undefined && purpose !== undefined && HOLD_PURPOSES.includes(purpose)
  return (
    move.recordedBy.kind === 'system' ||
    input.cutover === true ||
    holdMove ||
    transitionSkipsGates(move.transition) ||
    move.fromCategory === move.toCategory
  )
}

export async function applicationPreflight(
  tx: Tx,
  move: PendingMove,
  signal: AbortSignal,
): Promise<Result<void, PreflightError>> {
  const app = await loadApplicationContext(tx, move.case.id, signal)
  if (app === null) return ok(undefined)
  const input = applicationMoveInput(move.kindInput)
  const actor = move.recordedBy
  const recording = { transition: move.transition, kindInput: move.kindInput, app }
  if (actor.kind === 'staff' && !(await staffMayRecordPurpose(tx, actor, recording, signal))) {
    return err('forbidden')
  }
  if (actor.kind === 'system' && !systemMayRecord(move.transition.purpose, input)) {
    return err('forbidden')
  }
  if (await holdRefuses(tx, move, input, signal)) return err('blocked_by_hold')
  if (gatesSkipped(move, input)) return ok(undefined)
  const results = await evaluateGates(tx, app, move.toCategory, move.effectiveOn, signal)
  const blocking = gatesForClosureReason(results, input.closureReason)
  return blocking.some((g) => g.effective === 'blocked')
    ? err({ gateBlocked: blocking })
    : ok(undefined)
}

export async function applicationBeforeMove(
  tx: Tx,
  move: PendingMove,
  signal: AbortSignal,
): Promise<Result<void, MoveError>> {
  const checked = await applicationPreflight(tx, move, signal)
  if (checked.ok) return checked
  return err(typeof checked.error === 'string' ? checked.error : 'condition_unmet')
}
