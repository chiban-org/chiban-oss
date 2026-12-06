import { and, desc, eq, isNull } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { caseTransitions } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle, transitionOf } from '@/features/lifecycle/pinnedLifecycle'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'

export interface EnteredBy {
  transitionKey: string
  purpose: MovePurpose | null
  effectiveOn: CivilDate
}

export async function enteredBy(db: DbOrTx, ref: CaseRef): Promise<EnteredBy | null> {
  const row = await loadCaseRow(db, ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) return null
  const [entered] = await db
    .select()
    .from(caseTransitions)
    .where(
      and(
        eq(caseTransitions.caseKind, ref.kind),
        eq(caseTransitions.caseId, ref.id),
        eq(caseTransitions.toState, row.state),
        isNull(caseTransitions.supersededBy),
      ),
    )
    .orderBy(desc(caseTransitions.seq))
    .limit(1)
  if (entered === undefined) return null
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  return {
    transitionKey: entered.transitionKey,
    purpose: transitionOf(lifecycle, entered.transitionKey)?.purpose ?? null,
    effectiveOn: entered.effectiveOn as CivilDate,
  }
}

export async function isSuspendedCase(db: DbOrTx, ref: CaseRef): Promise<boolean> {
  return (await enteredBy(db, ref))?.purpose === 'suspend'
}
