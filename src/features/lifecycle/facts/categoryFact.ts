import type { DbOrTx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import type { FactCondition } from '@/features/packs/schema/factConditions'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import type { CaseFactContext } from './caseFacts'

export function categoryHolds(
  ctx: CaseFactContext,
  when: Extract<FactCondition, { fact: 'category' }>,
): boolean {
  return ctx.category !== undefined && ctx.category !== null && when.in.includes(ctx.category)
}

export async function categoryOf(db: DbOrTx, ref: CaseRef): Promise<StateCategory | null> {
  return (await loadCaseRow(db, ref))?.stateCategory ?? null
}
