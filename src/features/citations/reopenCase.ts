import { eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { citations, enforcementCases } from '@/db/schema'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { withStatus } from '@/features/lifecycle/kinds/legacyCategories'
import { formatCivilDate } from '@/lib/formatDate'
import type { CivilDate } from '@/types/civilDate'

type CaseRow = typeof enforcementCases.$inferSelect

const FINISHED: readonly string[] = ['resolved', 'closed']

export async function lockCaseOfCitation(tx: Tx, citationId: string): Promise<CaseRow | null> {
  const [owner] = await tx
    .select({ caseId: citations.caseId })
    .from(citations)
    .where(eq(citations.id, citationId))
  if (owner === undefined) return null
  const [kase] = await tx
    .select()
    .from(enforcementCases)
    .where(eq(enforcementCases.id, owner.caseId))
    .for('update')
  return kase ?? null
}

export async function reopenFinishedCase(
  tx: Tx,
  actor: Actor,
  input: { kase: CaseRow; receivedOn: CivilDate },
  signal: AbortSignal,
): Promise<void> {
  const { kase } = input
  if (!FINISHED.includes(kase.status)) return
  await tx
    .update(enforcementCases)
    .set({
      ...withStatus('enforcement_case', 'violation_found'),
      closedOn: null,
      closureReason: null,
      rowVersion: kase.rowVersion + 1,
      updatedAt: new Date(),
    })
    .where(eq(enforcementCases.id, kase.id))
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: 'enforcement.case_reopened',
      entityType: 'enforcement_case',
      entityId: kase.id,
      before: { status: kase.status, closedOn: kase.closedOn },
      after: {
        status: 'violation_found',
        reason: `A timely response dated ${formatCivilDate(input.receivedOn)} superseded the default order.`,
      },
    },
    signal,
  )
}
