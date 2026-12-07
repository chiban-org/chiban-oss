import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx, Tx } from '@/db/client'
import { appeals, applications, projectCases, townCases } from '@/db/schema'
import type { CaseKind, CaseRef } from '@/features/lifecycle/caseRef'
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

type OtherCaseTable = typeof appeals | typeof projectCases | typeof townCases

const OTHER_CASE_TABLES = new Map<CaseKind, OtherCaseTable>([
  ['appeal', appeals],
  ['project_case', projectCases],
  ['town_case', townCases],
])

export function hasCaseTable(kind: CaseKind): boolean {
  return kind === 'application' || OTHER_CASE_TABLES.has(kind)
}

function otherTableOf(ref: CaseRef): OtherCaseTable {
  const table = OTHER_CASE_TABLES.get(ref.kind)
  if (table === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'This case kind has no case table yet', {
      kind: ref.kind,
    })
  }
  return table
}

interface OtherStoredRow {
  state: string | null
  stateCategory: StateCategory | null
  rowVersion: number
  lifecycleKey: string | null
  lifecycleVersion: number | null
  projectId?: string
}

function fromOther(ref: CaseRef, row: OtherStoredRow): CaseRow {
  if (row.state === null || row.stateCategory === null || row.lifecycleKey === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'This case has no lifecycle', { ...ref })
  }
  return {
    ref,
    state: row.state,
    stateCategory: row.stateCategory,
    rowVersion: row.rowVersion,
    lifecycleKey: row.lifecycleKey,
    lifecycleVersion: row.lifecycleVersion,
    settingVersions: {},
    projectId: row.projectId ?? null,
  }
}

function fromApplication(ref: CaseRef, row: typeof applications.$inferSelect): CaseRow {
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

async function selectRow(db: DbOrTx, ref: CaseRef, lock: boolean): Promise<CaseRow | null> {
  if (ref.kind === 'application') {
    const query = db.select().from(applications).where(eq(applications.id, ref.id))
    const [row] = lock ? await query.for('update') : await query
    return row === undefined ? null : fromApplication(ref, row)
  }
  const table = otherTableOf(ref)
  const query = db.select().from(table).where(eq(table.id, ref.id))
  const [row] = lock ? await query.for('update') : await query
  return row === undefined ? null : fromOther(ref, row)
}

export async function lockCaseRow(tx: Tx, ref: CaseRef): Promise<CaseRow | null> {
  return await selectRow(tx, ref, true)
}

export async function loadCaseRow(db: DbOrTx, ref: CaseRef): Promise<CaseRow | null> {
  return await selectRow(db, ref, false)
}

export async function writeCaseState(
  tx: Tx,
  ref: CaseRef,
  next: { state: string; stateCategory: StateCategory; rowVersion: number },
): Promise<void> {
  if (ref.kind === 'application') {
    await tx
      .update(applications)
      .set({ ...next, updatedAt: new Date() })
      .where(eq(applications.id, ref.id))
    return
  }
  const table = otherTableOf(ref)
  await tx.update(table).set(next).where(eq(table.id, ref.id))
}
