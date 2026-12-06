import type { DbOrTx } from '@/db/client'
import type { ShownOutcome } from '@/features/applications/firedOutcomes'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { firedMoveOf } from '@/features/lifecycle/readers/outcomeMoves'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'

export async function shownRunnerOutcome(
  db: DbOrTx,
  applicationId: string,
): Promise<ShownOutcome | null | undefined> {
  const ref = { kind: 'application', id: applicationId } as const
  const row = await loadCaseRow(db, ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) return undefined
  const fired = await firedMoveOf(db, ref)
  if (fired === null) return null
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const citation = lifecycle.transitions.find((t) => t.key === fired.transitionKey)?.citation
  return {
    result: 'recommendation_final',
    firedOn: fired.firedOn,
    dueOn: fired.dueOn,
    legalEffectiveOn: fired.effectiveOn,
    citation: citation?.label ?? '',
  }
}
