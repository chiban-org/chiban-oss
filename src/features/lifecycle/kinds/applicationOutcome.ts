import { and, desc, eq, isNull, or } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { caseTransitions } from '@/db/schema'
import { type AnyActor, toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import { cancelOpenInspections } from '@/features/inspections/permitStateEffect'
import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { reopenOutcomeSeries } from '@/features/lifecycle/kinds/reopenOutcomeSeries'
import { enteredStateIn } from '@/features/lifecycle/versions/recordedMoves'
import { queueForParties } from '@/features/notifications/queue'
import { loadPack } from '@/features/packs/loadPack'
import { applyOutcomeSeries } from '@/features/records/assignments'
import type { CivilDate } from '@/types/civilDate'
import { inspectionCancelReason } from './applicationEffects'
import { applicationMoveInput } from './applicationPayloads'
import type { RecordedMove } from './registry'

function endsApplication(move: RecordedMove): boolean {
  return move.transition.purpose === 'withdraw'
}

export async function recordOutcome(
  tx: Tx,
  move: RecordedMove,
  signal: AbortSignal,
): Promise<void> {
  const id = move.case.id
  const on = move.firedOn ?? move.effectiveOn
  if (move.toCategory === 'closed_denied') {
    await applyOutcomeSeries(tx, id, 'denied', on, signal)
    const imported = applicationMoveInput(move.kindInput).cutover === true
    if (!move.byLaw && !imported)
      await queueForParties(tx, { event: 'application_denied', applicationId: id }, signal)
  }
  if (move.toCategory === 'closed_other' && endsApplication(move)) {
    await applyOutcomeSeries(tx, id, 'withdrawn', move.effectiveOn, signal)
  }
  if (move.transition.purpose === 'expire') {
    await applyOutcomeSeries(tx, id, 'expired', move.effectiveOn, signal)
  }
  const reason = inspectionCancelReason(move)
  if (reason !== undefined) {
    await cancelOpenInspections(tx, id, reason, signal, {
      effectiveOn: move.effectiveOn,
      now: move.recordedAt,
    })
  }
}

export async function enteredOn(tx: Tx, move: RecordedMove): Promise<CivilDate | null> {
  const pack = loadPack()
  const rows = await tx
    .select()
    .from(caseTransitions)
    .where(
      and(
        eq(caseTransitions.caseKind, move.case.kind),
        eq(caseTransitions.caseId, move.case.id),
        or(
          and(isNull(caseTransitions.supersededBy), isNull(caseTransitions.supersededAt)),
          eq(caseTransitions.supersededBy, move.transitionId),
        ),
      ),
    )
    .orderBy(desc(caseTransitions.seq))
  const entered = rows.find(
    (r) => enteredStateIn(pack, r, move.lifecycle.version) === move.fromState,
  )
  return (entered?.firedOn ?? entered?.effectiveOn ?? null) as CivilDate | null
}

export async function reopenOutcome(
  tx: Tx,
  move: RecordedMove,
  signal: AbortSignal,
): Promise<void> {
  const deniedOn = await enteredOn(tx, move)
  if (deniedOn !== null) await reopenOutcomeSeries(tx, move.case.id, deniedOn, signal)
}

export async function auditMove(
  tx: Tx,
  move: RecordedMove,
  stateCategory: string,
  signal: AbortSignal,
) {
  await writeAudit(
    tx,
    {
      actor: toAuditActor(move.recordedBy),
      action: 'application.transition',
      entityType: 'application',
      entityId: move.case.id,
      before: { state: move.fromState, stateCategory: move.fromCategory },
      after: {
        state: move.toState ?? move.fromState,
        stateCategory,
        transitionKey: move.transition.key,
        ...carriedNote(applicationMoveInput(move.kindInput).cutover === true),
      },
    },
    signal,
  )
}

export const CUTOVER_GATE_NOTE = 'Status carried from the prior system; gates not evaluated'

function carriedNote(cutover: boolean): { note?: string } {
  return cutover ? { note: CUTOVER_GATE_NOTE } : {}
}

export async function auditFiling(
  tx: Tx,
  actor: AnyActor,
  filing: { applicationId: string; substep: string | null; state: string; cutover: boolean },
  signal: AbortSignal,
) {
  await writeAudit(
    tx,
    {
      actor: toAuditActor(actor),
      action: 'application.transition',
      entityType: 'application',
      entityId: filing.applicationId,
      before: { state: PRE_FILING_STATE, substep: filing.substep },
      after: { state: filing.state, ...carriedNote(filing.cutover) },
    },
    signal,
  )
}

function refusedBySilence(move: RecordedMove): boolean {
  return (
    move.toCategory === 'closed_denied' && move.transition.operationOfLaw?.trigger === 'on_elapse'
  )
}

export async function auditDeemedRefusal(tx: Tx, move: RecordedMove, signal: AbortSignal) {
  if (!refusedBySilence(move) || move.byLawClock === null) return
  await writeAudit(
    tx,
    {
      actor: toAuditActor(move.recordedBy),
      action: 'application.deemed_refusal',
      entityType: 'application',
      entityId: move.case.id,
      after: {
        ruleKey: move.byLawClock.ruleKey,
        dueOn: move.byLawClock.dueOn,
        firedOn: move.firedOn ?? move.effectiveOn,
      },
    },
    signal,
  )
}
