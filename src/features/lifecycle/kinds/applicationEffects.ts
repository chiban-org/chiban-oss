import type { Tx } from '@/db/client'
import type { ApplicationContext } from '@/features/applications/context'
import type { AnyActor } from '@/features/audit/actorRef'
import { assessFees } from '@/features/fees/assess'
import type { PermitStateReason } from '@/features/inspections/permitStateEffect'
import { feeBalance } from '@/features/ledger/feeBalance'
import { queueForParties } from '@/features/notifications/queue'
import { TERMINAL_CATEGORIES } from '@/features/packs/schema/stateCategories'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import { applicationMoveInput } from './applicationPayloads'
import type { RecordedMove } from './registry'

const TERMINAL: readonly string[] = TERMINAL_CATEGORIES

export async function assessAtDecision(
  tx: Tx,
  actor: AnyActor,
  app: ApplicationContext,
  signal: AbortSignal,
  on?: CivilDate,
): Promise<Result<void, 'fees_incomplete'>> {
  const assessed = await assessFees(tx, app.id, 'at_approval', actor, signal, undefined, on)
  return await afterAssessing(tx, app.id, assessed, signal)
}

async function afterAssessing(
  tx: Tx,
  applicationId: string,
  assessed: Result<unknown, 'incomplete' | 'fees_barred'>,
  signal: AbortSignal,
): Promise<Result<void, 'fees_incomplete'>> {
  if (!assessed.ok) return assessed.error === 'fees_barred' ? ok(undefined) : err('fees_incomplete')
  await notifyFeesDue(tx, applicationId, signal)
  return ok(undefined)
}

export async function assessDirectIssue(
  tx: Tx,
  move: RecordedMove,
  app: ApplicationContext,
  signal: AbortSignal,
): Promise<Result<void, 'fees_incomplete'>> {
  if (app.typeBody.payTiming === 'at_intake') return ok(undefined)
  const assessed = await assessFees(
    tx,
    app.id,
    'at_approval',
    move.recordedBy,
    signal,
    undefined,
    move.effectiveOn,
  )
  return await afterAssessing(tx, app.id, assessed, signal)
}

async function notifyFeesDue(tx: Tx, applicationId: string, signal: AbortSignal): Promise<void> {
  const balance = await feeBalance(tx, applicationId, signal)
  if (balance.dueCents <= 0) return
  await queueForParties(
    tx,
    {
      event: 'fees_due',
      applicationId,
      discriminator: String(balance.dueCents),
      extra: { amountCents: balance.dueCents },
    },
    signal,
  )
}

export function inspectionCancelReason(move: RecordedMove): PermitStateReason | undefined {
  const purpose = move.transition.purpose
  if (!TERMINAL.includes(move.toCategory) || move.toCategory === 'closed_denied') return undefined
  return purpose === 'expire' ? 'permit_expired' : 'permit_closed'
}

export function issuedOnFor(move: RecordedMove, app: ApplicationContext) {
  return move.toCategory === 'active' ? (app.issuedOn ?? move.effectiveOn) : app.issuedOn
}

export function closureReasonFor(move: RecordedMove, app: ApplicationContext): string | null {
  const given = applicationMoveInput(move.kindInput).closureReason
  if (given !== undefined) return given
  if (move.toCategory !== 'closed_approved') return app.closureReason
  return app.typeBody.workflow.closesOn
}

export function notifiesIssue(move: RecordedMove): boolean {
  const entered = move.toState !== null && move.toCategory === 'active'
  return (
    entered &&
    move.fromCategory !== 'active' &&
    !move.byLaw &&
    applicationMoveInput(move.kindInput).cutover !== true
  )
}

export async function queueIssueNotice(tx: Tx, move: RecordedMove, signal: AbortSignal) {
  await queueForParties(tx, { event: 'application_issued', applicationId: move.case.id }, signal)
}
