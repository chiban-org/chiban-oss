import { and, asc, eq, type SQL, sql } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import {
  complaints,
  enforcementCases,
  enforcementNotes,
  enforcementOrders,
  violationFindings,
} from '@/db/schema'
import { hasFullRecordAccess } from '@/features/access/roles'
import type { Actor } from '@/features/auth/actor'
import { disclosedSql } from '@/features/disclosure/disclosedSql'
import { caseStateLabel } from '@/features/enforcement/caseStates'
import { PROVISION_KIND_LABELS } from '@/features/enforcement/labels'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export function enforcementCaseVisibleTo(actor: Actor | null): SQL {
  if (actor !== null && hasFullRecordAccess(actor)) return sql`true`
  return disclosedSql('enforcement_case', enforcementCases.id)
}

export interface PublicCaseView {
  kind: 'public'
  caseId: string
  number: string
  statusLabel: string
  openedOn: CivilDate
  closedOn: CivilDate | null
  summary: string
  approvedComplaintText: string[]
  provisions: string[]
  orders: { number: string; issuedOn: CivilDate }[]
}

export interface StaffCaseView {
  kind: 'staff'
  row: typeof enforcementCases.$inferSelect
  disclosed: boolean
  complaints: (typeof complaints.$inferSelect)[]
  notes: (typeof enforcementNotes.$inferSelect)[]
}

export type CaseView = PublicCaseView | StaffCaseView

export function publicCaseView(
  row: typeof enforcementCases.$inferSelect,
  extras: Pick<PublicCaseView, 'approvedComplaintText' | 'provisions' | 'orders'>,
): PublicCaseView {
  return {
    kind: 'public',
    caseId: row.id,
    number: row.number,
    statusLabel: caseStateLabel(row),
    openedOn: row.openedOn as CivilDate,
    closedOn: row.closedOn as CivilDate | null,
    summary: row.publicSummary ?? '',
    ...extras,
  }
}

export async function publicExtras(
  db: DbOrTx,
  caseId: string,
): Promise<Pick<PublicCaseView, 'approvedComplaintText' | 'provisions' | 'orders'>> {
  const [texts, findings, orders] = await Promise.all([
    db
      .select({ text: complaints.descriptionPublic })
      .from(complaints)
      .where(and(eq(complaints.caseId, caseId), sql`${complaints.descriptionPublic} is not null`))
      .orderBy(asc(complaints.createdAt)),
    db
      .select({ kind: violationFindings.provisionKind, ref: violationFindings.provisionRef })
      .from(violationFindings)
      .where(eq(violationFindings.caseId, caseId))
      .orderBy(asc(violationFindings.foundOn)),
    db
      .select({ number: enforcementOrders.number, issuedOn: enforcementOrders.issuedOn })
      .from(enforcementOrders)
      .where(
        and(eq(enforcementOrders.caseId, caseId), sql`${enforcementOrders.issuedOn} is not null`),
      )
      .orderBy(asc(enforcementOrders.number)),
  ])
  return {
    approvedComplaintText: texts.flatMap((r) => (r.text === null ? [] : [r.text])),
    provisions: findings.map((f) => `${PROVISION_KIND_LABELS[f.kind]}: ${f.ref}`),
    orders: orders.flatMap((o) =>
      o.issuedOn === null ? [] : [{ number: o.number, issuedOn: o.issuedOn as CivilDate }],
    ),
  }
}

export async function getCase(
  db: DbOrTx,
  actor: Actor | null,
  caseId: string,
  signal: AbortSignal,
): Promise<Result<CaseView, 'not_found'>> {
  signal.throwIfAborted()
  const [found] = await db
    .select({
      row: enforcementCases,
      disclosed: disclosedSql('enforcement_case', enforcementCases.id).mapWith(Boolean),
    })
    .from(enforcementCases)
    .where(and(eq(enforcementCases.id, caseId), enforcementCaseVisibleTo(actor)))
  if (found === undefined) return err('not_found')
  const { row, disclosed } = found
  if (actor === null || !hasFullRecordAccess(actor)) {
    return ok(publicCaseView(row, await publicExtras(db, row.id)))
  }
  const [caseComplaints, notes] = await Promise.all([
    db
      .select()
      .from(complaints)
      .where(eq(complaints.caseId, row.id))
      .orderBy(asc(complaints.createdAt)),
    db
      .select()
      .from(enforcementNotes)
      .where(eq(enforcementNotes.caseId, row.id))
      .orderBy(asc(enforcementNotes.createdAt)),
  ])
  return ok({ kind: 'staff', row, disclosed, complaints: caseComplaints, notes })
}
