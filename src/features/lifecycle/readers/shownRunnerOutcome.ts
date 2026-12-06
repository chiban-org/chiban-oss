import type { DbOrTx } from '@/db/client'
import type { ShownOutcome } from '@/features/applications/firedOutcomes'
import { operativeDecisionOf } from '@/features/lifecycle/readers/outcomeMoves'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import type { Lifecycle, LifecycleTransition } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

export function refusesByElapse(
  transition: LifecycleTransition,
  lifecycle: Lifecycle,
  toState: string | null,
): boolean {
  if (transition.operationOfLaw?.trigger !== 'on_elapse') return false
  return lifecycle.states.find((s) => s.key === toState)?.category === 'closed_denied'
}

export async function shownRunnerOutcome(
  db: DbOrTx,
  applicationId: string,
): Promise<ShownOutcome | null | undefined> {
  const ref = { kind: 'application', id: applicationId } as const
  const row = await loadCaseRow(db, ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) return undefined
  const decision = await operativeDecisionOf(db, ref)
  if (decision === null || decision.transition.operationOfLaw === undefined) return null
  const payload = decision.move.payload as Record<string, unknown>
  return {
    result: refusesByElapse(decision.transition, decision.live.lifecycle, decision.move.toState)
      ? 'refused'
      : 'recommendation_final',
    firedOn: (decision.move.firedOn ?? String(payload.fired_on)) as CivilDate,
    dueOn: String(payload.due_on) as CivilDate,
    legalEffectiveOn: decision.move.effectiveOn as CivilDate,
    citation: decision.transition.citation?.label ?? '',
  }
}
