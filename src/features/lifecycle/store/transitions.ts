import { and, asc, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx, Tx } from '@/db/client'
import { caseTransitions } from '@/db/schema'
import type { CaseKind, CaseRef } from '@/features/lifecycle/caseRef'
import type { DeciderRef } from '@/features/lifecycle/runner/types'
import type { CivilDate } from '@/types/civilDate'

export interface NewCaseTransition {
  caseKind: CaseKind
  caseId: string
  lifecycleKey: string
  lifecycleVersion: number
  transitionKey: string
  fromState: string
  toState: string | null
  outcome: string | null
  stepType: string
  payload: Record<string, unknown>
  decidedBy: DeciderRef
  recordedBy: string | null
  effectiveOn: CivilDate
  settingVersions: Record<string, unknown>
  recordedAt: Date
  firedOn: CivilDate | null
}

export type CaseTransitionRow = typeof caseTransitions.$inferSelect

export async function recordCaseTransition(
  tx: Tx,
  row: NewCaseTransition,
): Promise<{ id: string; seq: number }> {
  const [made] = await tx
    .insert(caseTransitions)
    .values(row)
    .returning({ id: caseTransitions.id, seq: caseTransitions.seq })
  if (made === undefined)
    throw new AppError(ErrorIds.DB_INVARIANT, 'case transition insert returned no row')
  return made
}

export async function caseTransitionsFor(db: DbOrTx, ref: CaseRef): Promise<CaseTransitionRow[]> {
  return await db
    .select()
    .from(caseTransitions)
    .where(and(eq(caseTransitions.caseKind, ref.kind), eq(caseTransitions.caseId, ref.id)))
    .orderBy(asc(caseTransitions.seq))
}
