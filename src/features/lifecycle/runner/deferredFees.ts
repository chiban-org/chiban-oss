import { and, count, eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { auditLog } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'

export const FEES_DEFERRED_ACTION = 'fees.assessment_deferred'

export async function deferredAuditCount(tx: Tx, ref: CaseRef): Promise<number> {
  const [row] = await tx
    .select({ n: count() })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.entityType, 'application'),
        eq(auditLog.entityId, ref.id),
        eq(auditLog.action, FEES_DEFERRED_ACTION),
      ),
    )
  return row?.n ?? 0
}
