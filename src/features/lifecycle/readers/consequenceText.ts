import type { DbOrTx } from '@/db/client'
import type { CaseKind } from '@/features/lifecycle/caseRef'
import { evaluateCondition, loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'

const NEVER_ABORTED = new AbortController().signal

export async function consequenceText(
  db: DbOrTx,
  clock: { caseKind: CaseKind; caseId: string; ruleKey: string },
): Promise<string | null> {
  if (clock.caseKind !== 'application') return null
  const ref = { kind: clock.caseKind, id: clock.caseId }
  const row = await loadCaseRow(db, ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) return null
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const naming = lifecycle.transitions.find(
    (t) => t.operationOfLaw?.clock === clock.ruleKey && t.operationOfLaw.select !== undefined,
  )
  const select = naming?.operationOfLaw?.select
  if (select === undefined) return null
  const ctx = await loadFactContext(db, ref, NEVER_ABORTED, {})
  const matched = select.find((entry) => evaluateCondition(ctx, entry.when))
  return matched?.text ?? null
}
