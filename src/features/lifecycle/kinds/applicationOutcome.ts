import { and, desc, eq, isNull, or } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { caseTransitions } from '@/db/schema'
import { toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import { cancelOpenInspections } from '@/features/inspections/permitStateEffect'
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
  const purpose = move.transition.purpose
  if (purpose !== undefined) return purpose === 'withdraw'
  return move.transition.actors.some((a) => a === 'applicant' || a === 'official')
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
  if (reason !== undefined) await cancelOpenInspections(tx, id, reason, signal)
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
      },
    },
    signal,
  )
}
