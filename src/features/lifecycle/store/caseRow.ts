import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx, Tx } from '@/db/client'
import { applications } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { StateCategory } from '@/features/packs/schema/stateCategories'

export interface CaseRow {
  ref: CaseRef
  state: string
  stateCategory: StateCategory
  rowVersion: number
  lifecycleKey: string | null
  lifecycleVersion: number | null
  settingVersions: Record<string, unknown>
  projectId: string | null
}

function requireApplication(ref: CaseRef): void {
  if (ref.kind !== 'application') {
    throw new AppError(ErrorIds.DB_INVARIANT, 'This case kind has no case table yet', {
      kind: ref.kind,
    })
  }
}

function toCaseRow(ref: CaseRef, row: typeof applications.$inferSelect): CaseRow {
  return {
    ref,
    state: row.state,
    stateCategory: row.stateCategory,
    rowVersion: row.rowVersion,
    lifecycleKey: row.lifecycleKey,
    lifecycleVersion: row.lifecycleVersion,
    settingVersions: row.configPins as Record<string, unknown>,
    projectId: row.projectId,
  }
}

export async function lockCaseRow(tx: Tx, ref: CaseRef): Promise<CaseRow | null> {
  requireApplication(ref)
  const [row] = await tx
    .select()
    .from(applications)
    .where(eq(applications.id, ref.id))
    .for('update')
  return row === undefined ? null : toCaseRow(ref, row)
}

export async function loadCaseRow(db: DbOrTx, ref: CaseRef): Promise<CaseRow | null> {
  requireApplication(ref)
  const [row] = await db.select().from(applications).where(eq(applications.id, ref.id))
  return row === undefined ? null : toCaseRow(ref, row)
}

export async function writeCaseState(
  tx: Tx,
  ref: CaseRef,
  next: { state: string; stateCategory: StateCategory; rowVersion: number },
): Promise<void> {
  requireApplication(ref)
  await tx
    .update(applications)
    .set({
      state: next.state,
      stateCategory: next.stateCategory,
      rowVersion: next.rowVersion,
      updatedAt: new Date(),
    })
    .where(eq(applications.id, ref.id))
}
