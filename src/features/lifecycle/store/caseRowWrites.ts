import { eq } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import {
  type appeals,
  applications,
  citations,
  enforcementCases,
  enforcementOrders,
  inspections,
  type projectCases,
  rtkRequests,
  type townCases,
} from '@/db/schema'
import type { RecordRef } from '@/features/documents/types'
import { bookingFor } from '@/features/inspections/booking'
import { legacyStatusOf } from '@/features/lifecycle/kinds/legacyCategories'
import type { StateCategory } from '@/features/packs/schema/stateCategories'

export interface StateWrite {
  state: string
  stateCategory: StateCategory
  rowVersion: number
}

export type OtherCaseTable =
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

export interface CaseTableEntry {
  table: OtherCaseTable
  write(tx: Tx, id: string, next: StateWrite): Promise<void>
  unpinnedIsAbsent?: true
  projectIdOf?(db: DbOrTx, id: string): Promise<string | null>
  numberOf?(db: DbOrTx, id: string): Promise<string | null>
  documentRecordOf?(db: DbOrTx, id: string): Promise<RecordRef | null>
}

export function writeTo(table: typeof appeals | typeof projectCases | typeof townCases) {
  return async (tx: Tx, id: string, next: StateWrite) => {
    await tx.update(table).set(next).where(eq(table.id, id))
  }
}

export function numberIn(table: NumberedTable) {
  return async (db: DbOrTx, id: string) => {
    const [row] = await db.select({ number: table.number }).from(table).where(eq(table.id, id))
    return row?.number ?? null
  }
}

export function ownRecord(kind: RecordRef['kind']) {
  return (_db: DbOrTx, id: string) => Promise.resolve({ kind, id })
}

export function caseRecordOf(table: typeof enforcementOrders | typeof citations) {
  return async (db: DbOrTx, id: string): Promise<RecordRef | null> => {
    const [row] = await db.select({ caseId: table.caseId }).from(table).where(eq(table.id, id))
    return row === undefined ? null : { kind: 'enforcement_case', id: row.caseId }
  }
}

export async function inspectionProjectId(db: DbOrTx, id: string): Promise<string | null> {
  const [row] = await db
    .select({ projectId: applications.projectId })
    .from(inspections)
    .innerJoin(applications, eq(applications.id, inspections.applicationId))
    .where(eq(inspections.id, id))
  return row?.projectId ?? null
}

export async function writeEnforcementCase(tx: Tx, id: string, next: StateWrite): Promise<void> {
  const status = legacyStatusOf('enforcement_case', next.state)
  await tx
    .update(enforcementCases)
    .set({ ...next, ...status, updatedAt: new Date() })
    .where(eq(enforcementCases.id, id))
}

export async function writeEnforcementOrder(tx: Tx, id: string, next: StateWrite): Promise<void> {
  const status = legacyStatusOf('enforcement_order', next.state)
  await tx
    .update(enforcementOrders)
    .set({ ...next, ...status })
    .where(eq(enforcementOrders.id, id))
}

export async function writeCitation(tx: Tx, id: string, next: StateWrite): Promise<void> {
  const status = legacyStatusOf('citation', next.state)
  await tx
    .update(citations)
    .set({ ...next, ...status })
    .where(eq(citations.id, id))
}

export async function writeInspection(tx: Tx, id: string, next: StateWrite): Promise<void> {
  const status = legacyStatusOf('inspection', next.state)
  await tx
    .update(inspections)
    .set({
      ...next,
      ...status,
      bookingStatus: bookingFor(next.stateCategory),
      updatedAt: new Date(),
    })
    .where(eq(inspections.id, id))
}

export async function writeRecordsRequest(tx: Tx, id: string, next: StateWrite): Promise<void> {
  const status = legacyStatusOf('records_request', next.state)
  await tx
    .update(rtkRequests)
    .set({ ...next, ...status })
    .where(eq(rtkRequests.id, id))
}
