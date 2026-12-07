import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx, Tx } from '@/db/client'
import {
  appeals,
  applications,
  citations,
  enforcementCases,
  enforcementOrders,
  inspections,
  projectCases,
  rtkRequests,
  townCases,
} from '@/db/schema'
import type { RecordRef } from '@/features/documents/types'
import type { CaseKind, CaseRef } from '@/features/lifecycle/caseRef'
import { legacyStatusOf } from '@/features/lifecycle/kinds/legacyCategories'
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

export interface StateWrite {
  state: string
  stateCategory: StateCategory
  rowVersion: number
}

type OtherCaseTable =
  | typeof appeals
  | typeof projectCases
  | typeof townCases
  | typeof enforcementCases
  | typeof enforcementOrders
  | typeof citations
  | typeof inspections
  | typeof rtkRequests

type NumberedTable =
  | typeof townCases
  | typeof enforcementCases
  | typeof enforcementOrders
  | typeof citations
  | typeof rtkRequests

interface CaseTableEntry {
  table: OtherCaseTable
  write(tx: Tx, id: string, next: StateWrite): Promise<void>
  projectIdOf?(db: DbOrTx, id: string): Promise<string | null>
  numberOf?(db: DbOrTx, id: string): Promise<string | null>
  documentRecordOf?(db: DbOrTx, id: string): Promise<RecordRef | null>
}

function writeTo(table: typeof appeals | typeof projectCases | typeof townCases) {
  return async (tx: Tx, id: string, next: StateWrite) => {
    await tx.update(table).set(next).where(eq(table.id, id))
  }
}

function numberIn(table: NumberedTable) {
  return async (db: DbOrTx, id: string) => {
    const [row] = await db.select({ number: table.number }).from(table).where(eq(table.id, id))
    return row?.number ?? null
  }
}

function ownRecord(kind: RecordRef['kind']) {
  return (_db: DbOrTx, id: string) => Promise.resolve({ kind, id })
}

function caseRecordOf(table: typeof enforcementOrders | typeof citations) {
  return async (db: DbOrTx, id: string): Promise<RecordRef | null> => {
    const [row] = await db.select({ caseId: table.caseId }).from(table).where(eq(table.id, id))
    return row === undefined ? null : { kind: 'enforcement_case', id: row.caseId }
  }
}

async function inspectionProjectId(db: DbOrTx, id: string): Promise<string | null> {
  const [row] = await db
    .select({ projectId: applications.projectId })
    .from(inspections)
    .innerJoin(applications, eq(applications.id, inspections.applicationId))
    .where(eq(inspections.id, id))
  return row?.projectId ?? null
}

const OTHER_CASE_TABLES = new Map<CaseKind, CaseTableEntry>([
  ['appeal', { table: appeals, write: writeTo(appeals) }],
  ['project_case', { table: projectCases, write: writeTo(projectCases) }],
  ['town_case', { table: townCases, write: writeTo(townCases), numberOf: numberIn(townCases) }],
  [
    'enforcement_case',
    {
      table: enforcementCases,
      write: async (tx, id, next) => {
        const status = legacyStatusOf('enforcement_case', next.state)
        await tx
          .update(enforcementCases)
          .set({ ...next, ...status, updatedAt: new Date() })
          .where(eq(enforcementCases.id, id))
      },
      numberOf: numberIn(enforcementCases),
      documentRecordOf: ownRecord('enforcement_case'),
    },
  ],
  [
    'enforcement_order',
    {
      table: enforcementOrders,
      write: async (tx, id, next) => {
        const status = legacyStatusOf('enforcement_order', next.state)
        await tx
          .update(enforcementOrders)
          .set({ ...next, ...status })
          .where(eq(enforcementOrders.id, id))
      },
      numberOf: numberIn(enforcementOrders),
      documentRecordOf: caseRecordOf(enforcementOrders),
    },
  ],
  [
    'citation',
    {
      table: citations,
      write: async (tx, id, next) => {
        const status = legacyStatusOf('citation', next.state)
        await tx
          .update(citations)
          .set({ ...next, ...status })
          .where(eq(citations.id, id))
      },
      numberOf: numberIn(citations),
      documentRecordOf: caseRecordOf(citations),
    },
  ],
  [
    'inspection',
    {
      table: inspections,
      write: async (tx, id, next) => {
        const status = legacyStatusOf('inspection', next.state)
        await tx
          .update(inspections)
          .set({ ...next, ...status, updatedAt: new Date() })
          .where(eq(inspections.id, id))
      },
      projectIdOf: inspectionProjectId,
      documentRecordOf: ownRecord('inspection'),
    },
  ],
  [
    'records_request',
    {
      table: rtkRequests,
      write: async (tx, id, next) => {
        const status = legacyStatusOf('records_request', next.state)
        await tx
          .update(rtkRequests)
          .set({ ...next, ...status })
          .where(eq(rtkRequests.id, id))
      },
      numberOf: numberIn(rtkRequests),
      documentRecordOf: ownRecord('rtk_request'),
    },
  ],
])

export const OTHER_CASE_KINDS: readonly CaseKind[] = [...OTHER_CASE_TABLES.keys()]

export function hasCaseTable(kind: CaseKind): boolean {
  return kind === 'application' || OTHER_CASE_TABLES.has(kind)
}

function entryOf(kind: CaseKind): CaseTableEntry {
  const entry = OTHER_CASE_TABLES.get(kind)
  if (entry === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'This case kind has no case table yet', { kind })
  }
  return entry
}

export function caseTableOf(kind: CaseKind): typeof applications | OtherCaseTable {
  return kind === 'application' ? applications : entryOf(kind).table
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
  const entry = entryOf(ref.kind)
  const query = db.select().from(entry.table).where(eq(entry.table.id, ref.id))
  const [row] = lock ? await query.for('update') : await query
  if (row === undefined) return null
  const found = fromOther(ref, row)
  if (entry.projectIdOf === undefined) return found
  return { ...found, projectId: await entry.projectIdOf(db, ref.id) }
}

export async function lockCaseRow(tx: Tx, ref: CaseRef): Promise<CaseRow | null> {
  return await selectRow(tx, ref, true)
}

export async function loadCaseRow(db: DbOrTx, ref: CaseRef): Promise<CaseRow | null> {
  return await selectRow(db, ref, false)
}

export async function pinnedLifecycleOf(
  db: DbOrTx,
  ref: CaseRef,
): Promise<{ key: string; version: number } | null> {
  if (!hasCaseTable(ref.kind)) return null
  const table = caseTableOf(ref.kind)
  const [row] = await db
    .select({ key: table.lifecycleKey, version: table.lifecycleVersion })
    .from(table)
    .where(eq(table.id, ref.id))
  return row === undefined || row.key === null || row.version === null
    ? null
    : { key: row.key, version: row.version }
}

export async function caseNumberOf(db: DbOrTx, ref: CaseRef): Promise<string | null> {
  if (ref.kind === 'application') {
    const [row] = await db
      .select({ number: applications.number })
      .from(applications)
      .where(eq(applications.id, ref.id))
    return row?.number ?? null
  }
  return (await OTHER_CASE_TABLES.get(ref.kind)?.numberOf?.(db, ref.id)) ?? null
}

export async function caseDocumentRecord(db: DbOrTx, ref: CaseRef): Promise<RecordRef | null> {
  return (await OTHER_CASE_TABLES.get(ref.kind)?.documentRecordOf?.(db, ref.id)) ?? null
}

export async function writeCaseState(tx: Tx, ref: CaseRef, next: StateWrite): Promise<void> {
  if (ref.kind === 'application') {
    await tx
      .update(applications)
      .set({ ...next, updatedAt: new Date() })
      .where(eq(applications.id, ref.id))
    return
  }
  await entryOf(ref.kind).write(tx, ref.id, next)
}
