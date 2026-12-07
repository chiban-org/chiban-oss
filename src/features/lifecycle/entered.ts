import { and, desc, eq, isNull } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { caseTransitions } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { heldSuspended } from '@/features/lifecycle/holds/holdStatus'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { enteredStateIn, recordedTransition } from '@/features/lifecycle/versions/recordedMoves'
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
  const version = row.lifecycleVersion
  const pack = loadPack()
  const moves = await db
    .select()
    .from(caseTransitions)
    .where(
      and(
        eq(caseTransitions.caseKind, ref.kind),
        eq(caseTransitions.caseId, ref.id),
        isNull(caseTransitions.supersededBy),
      ),
    )
    .orderBy(desc(caseTransitions.seq))
  const entered = moves.find((m) => enteredStateIn(pack, m, version) === row.state)
  if (entered === undefined) return null
  return {
    transitionKey: entered.transitionKey,
    purpose: recordedTransition(pack, entered)?.purpose ?? null,
    effectiveOn: entered.effectiveOn as CivilDate,
  }
}

export async function isSuspendedCase(db: DbOrTx, ref: CaseRef): Promise<boolean> {
  const row = await loadCaseRow(db, ref)
  if (row?.stateCategory === 'active' && (await heldSuspended(db, ref))) return true
  return (await enteredBy(db, ref))?.purpose === 'suspend'
}
