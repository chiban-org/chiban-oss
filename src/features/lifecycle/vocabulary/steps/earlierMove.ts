import { and, desc, eq, isNull, ne } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { caseTransitions } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { type EarlierItem, itemKeysOf } from '@/features/lifecycle/steps/vocabulary/itemised'

export interface EarlierField {
  transition: string
  field: string
}

export async function earlierItems(
  db: DbOrTx,
  ref: CaseRef,
  from: EarlierField,
  excluding?: string,
): Promise<EarlierItem[] | null> {
  const [row] = await db
    .select({ payload: caseTransitions.payload })
    .from(caseTransitions)
    .where(
      and(
        eq(caseTransitions.caseKind, ref.kind),
        eq(caseTransitions.caseId, ref.id),
        eq(caseTransitions.transitionKey, from.transition),
        isNull(caseTransitions.supersededBy),
        ...(excluding === undefined ? [] : [ne(caseTransitions.id, excluding)]),
      ),
    )
    .orderBy(desc(caseTransitions.seq))
    .limit(1)
  if (row === undefined) return null
  const payload = (row.payload ?? {}) as Record<string, unknown>
  return itemKeysOf(payload[from.field]).map((key) => ({ key }))
}
