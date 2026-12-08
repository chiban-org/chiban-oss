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
  recordedInstruments,
  rtkRequests,
  townCases,
} from '@/db/schema'
import type { RecordRef } from '@/features/documents/types'
import type { CaseKind, CaseRef } from '@/features/lifecycle/caseRef'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import {
  type CaseTableEntry,
  caseRecordOf,
  inspectionProjectId,
  numberIn,
  type OtherCaseTable,
  ownRecord,
  type StateWrite,
  writeCitation,
  writeEnforcementCase,
  writeEnforcementOrder,
  writeInspection,
  writeRecordsRequest,
  writeTo,
} from './caseRowWrites'

export type { StateWrite } from './caseRowWrites'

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

const OTHER_CASE_TABLES = new Map<CaseKind, CaseTableEntry>([
  ['appeal', { table: appeals, write: writeTo(appeals) }],
  ['project_case', { table: projectCases, write: writeTo(projectCases) }],
  ['town_case', { table: townCases, write: writeTo(townCases), numberOf: numberIn(townCases) }],
  [
    'recorded_instrument',
    { table: recordedInstruments, write: writeTo(recordedInstruments), unpinnedIsAbsent: true },
  ],
  [
    'enforcement_case',
    {
      table: enforcementCases,
      write: writeEnforcementCase,
      unpinnedIsAbsent: true,
      numberOf: numberIn(enforcementCases),
      documentRecordOf: ownRecord('enforcement_case'),
    },
  ],
  [
    'enforcement_order',
    {
      table: enforcementOrders,
      write: writeEnforcementOrder,
      unpinnedIsAbsent: true,
      numberOf: numberIn(enforcementOrders),
      documentRecordOf: caseRecordOf(enforcementOrders),
    },
  ],
  [
    'citation',
    {
      table: citations,
      write: writeCitation,
      unpinnedIsAbsent: true,
      numberOf: numberIn(citations),
      documentRecordOf: caseRecordOf(citations),
    },
  ],
  [
    'inspection',
    {
      table: inspections,
      write: writeInspection,
      unpinnedIsAbsent: true,
      projectIdOf: inspectionProjectId,
      documentRecordOf: ownRecord('inspection'),
    },
  ],
  [
    'records_request',
    {
      table: rtkRequests,
      write: writeRecordsRequest,
      unpinnedIsAbsent: true,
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
  if (entry.unpinnedIsAbsent === true && row.lifecycleKey === null) return null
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

export function keepsDocuments(kind: CaseKind): boolean {
  return kind === 'application' || OTHER_CASE_TABLES.get(kind)?.documentRecordOf !== undefined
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
