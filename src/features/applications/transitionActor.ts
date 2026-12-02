import type { DbOrTx } from '@/db/client'
import type { ApplicationContext } from '@/features/applications/context'
import { mayManageApplication } from '@/features/applications/plumbingOwner'
import type { CoreState } from '@/features/applications/states'
import { isHoldMove } from '@/features/applications/transitionHold'
import type { AnyActor } from '@/features/audit/actorRef'
import { hasCapability } from '@/features/authz/capabilities'
import { mayActOnClassification } from '@/features/authz/classificationScope'
import { boardAcceptanceStep } from '@/features/boards/acceptanceStep'
import { boardOfApplication } from '@/features/boards/boardOf'
import { isActiveParty } from '@/features/projects/access'

const NO_FLAGS = { cutover: false, byOperationOfLaw: false, underHold: false }
const NEEDS_ISSUE_CAPABILITY: readonly CoreState[] = ['issued', 'decided', 'denied']
const BOARD_RECORD_STATES: readonly CoreState[] = ['under_review', 'decided', 'denied']

export async function isAllowedActor(
  tx: DbOrTx,
  actor: AnyActor,
  app: ApplicationContext,
  to: CoreState,
  flags: { cutover: boolean; byOperationOfLaw: boolean; underHold: boolean },
  signal: AbortSignal,
): Promise<boolean> {
  if (actor.kind === 'system')
    return to === 'expired' || ((to === 'denied' || to === 'decided') && flags.byOperationOfLaw)
  if (flags.cutover) return await hasCapability(tx, actor.userId, 'cutover.import', signal)
  if (flags.underHold && (await isHoldMove(tx, app, to, signal))) {
    return await hasCapability(tx, actor.userId, 'enforcement.manage', signal)
  }
  if (to === 'expired' || to === 'suspended') return false
  if (app.state === 'suspended' && to === 'issued') return false
  if (boardOfApplication(app) !== null && BOARD_RECORD_STATES.includes(to)) {
    return await hasCapability(tx, actor.userId, 'board.record', signal)
  }
  const classification = app.typeBody.classification
  if (NEEDS_ISSUE_CAPABILITY.includes(to)) {
    return await mayActOnClassification(tx, actor, 'permit.issue', classification, signal)
  }
  if (to === 'closed') {
    return (
      (await mayActOnClassification(tx, actor, 'permit.issue', classification, signal)) ||
      (await mayActOnClassification(tx, actor, 'inspection.record', classification, signal))
    )
  }
  if (to === 'withdrawn') {
    return (
      (await hasCapability(tx, actor.userId, 'application.manage', signal)) ||
      (await isActiveParty(tx, actor.userId, app.projectId))
    )
  }
  return await mayManageApplication(tx, actor, classification, signal)
}

export async function actorMayMove(
  db: DbOrTx,
  actor: AnyActor,
  app: ApplicationContext,
  to: CoreState,
  signal: AbortSignal,
): Promise<boolean> {
  return await isAllowedActor(db, actor, app, to, NO_FLAGS, signal)
}

export function needsStaffAcceptance(app: ApplicationContext, to: CoreState): boolean {
  if (app.state !== 'submitted' || to !== 'under_review') return false
  return boardAcceptanceStep(app) === 'staff'
}

export function needsBoardVote(app: ApplicationContext, to: CoreState): boolean {
  if (app.state !== 'submitted' || to !== 'under_review') return false
  const step = boardAcceptanceStep(app)
  return step !== null && step !== 'staff'
}
