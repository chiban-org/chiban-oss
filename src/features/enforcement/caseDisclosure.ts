import { and, eq, isNull } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { complaints, enforcementCases } from '@/db/schema'
import type { DisclosureAudience } from '@/features/disclosure/clearedFields'
import { disclosedSql } from '@/features/disclosure/disclosedSql'
import { publicExtras } from '@/features/enforcement/access'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { caseStatusOf } from '@/features/lifecycle/caseStatus'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { err, ok, type Result } from '@/types/result'

export function caseDisclosedSql() {
  return disclosedSql('enforcement_case', enforcementCases.id)
}

export async function caseDisclosureReady(
  tx: Tx,
  ref: CaseRef,
): Promise<Result<void, 'summary_missing' | 'review_incomplete'>> {
  const [row] = await tx
    .select({ summary: enforcementCases.publicSummary })
    .from(enforcementCases)
    .where(eq(enforcementCases.id, ref.id))
  if (row?.summary == null) return err('summary_missing')
  const [unreviewed] = await tx
    .select({ id: complaints.id })
    .from(complaints)
    .where(and(eq(complaints.caseId, ref.id), isNull(complaints.descriptionPublic)))
    .limit(1)
  return unreviewed === undefined ? ok(undefined) : err('review_incomplete')
}

export async function clearedCaseFields(
  db: DbOrTx,
  ref: CaseRef,
  _audience: DisclosureAudience,
): Promise<Record<string, unknown>> {
  const [row] = await db.select().from(enforcementCases).where(eq(enforcementCases.id, ref.id))
  const pinned = await loadCaseRow(db, ref)
  if (row === undefined || pinned === null) return {}
  const extras = await publicExtras(db, ref.id)
  return {
    number: row.number,
    location: row.locationText,
    status: caseStatusOf(pinned).label,
    summary: row.publicSummary,
    complaints: extras.approvedComplaintText,
    provisions: extras.provisions,
    orders: extras.orders,
  }
}
