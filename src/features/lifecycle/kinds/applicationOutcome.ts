import { and, desc, eq, isNull, or } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { caseTransitions } from '@/db/schema'
import { coreEquivalentOf } from '@/features/applications/states'
import { INSPECTION_CANCEL_REASON } from '@/features/applications/transitionEffects'
import { toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import { cancelOpenInspections } from '@/features/inspections/permitStateEffect'
import { reopenOutcomeSeries } from '@/features/lifecycle/kinds/reopenOutcomeSeries'
import { queueForParties } from '@/features/notifications/queue'
import { TERMINAL_CATEGORIES } from '@/features/packs/schema/stateCategories'
import { applyOutcomeSeries } from '@/features/records/assignments'
import type { CivilDate } from '@/types/civilDate'
import type { RecordedMove } from './registry'

const TERMINAL: readonly string[] = TERMINAL_CATEGORIES

export async function recordOutcome(
  tx: Tx,
  move: RecordedMove,
  signal: AbortSignal,
): Promise<void> {
  const id = move.case.id
  const on = move.firedOn ?? move.effectiveOn
  if (move.toCategory === 'closed_denied') {
    await applyOutcomeSeries(tx, id, 'denied', on, signal)
    if (!move.byLaw)
      await queueForParties(tx, { event: 'application_denied', applicationId: id }, signal)
  }
  const staffEnded = move.transition.actors.some((a) => a === 'applicant' || a === 'official')
  if (move.toCategory === 'closed_other' && staffEnded) {
    await applyOutcomeSeries(tx, id, 'withdrawn', move.effectiveOn, signal)
  }
  if (TERMINAL.includes(move.toCategory)) {
    const reason = INSPECTION_CANCEL_REASON[coreEquivalentOf('', move.toCategory, true)]
    if (reason !== undefined) await cancelOpenInspections(tx, id, reason, signal)
  }
}

export async function enteredOn(tx: Tx, move: RecordedMove): Promise<CivilDate | null> {
  const [entered] = await tx
    .select({ effectiveOn: caseTransitions.effectiveOn, firedOn: caseTransitions.firedOn })
    .from(caseTransitions)
    .where(
      and(
        eq(caseTransitions.caseKind, move.case.kind),
        eq(caseTransitions.caseId, move.case.id),
        eq(caseTransitions.toState, move.fromState),
        or(
          and(isNull(caseTransitions.supersededBy), isNull(caseTransitions.supersededAt)),
          eq(caseTransitions.supersededBy, move.transitionId),
        ),
      ),
    )
    .orderBy(desc(caseTransitions.seq))
    .limit(1)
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
