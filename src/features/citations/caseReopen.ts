import { eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { enforcementCases } from '@/db/schema'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { formatCivilDate } from '@/lib/formatDate'
import type { CivilDate } from '@/types/civilDate'

type CaseRow = typeof enforcementCases.$inferSelect

export async function auditCaseReopened(
  tx: Tx,
  actor: Actor,
  input: { before: CaseRow; receivedOn: CivilDate },
  signal: AbortSignal,
): Promise<void> {
  const { before } = input
  const [after] = await tx
    .select({ state: enforcementCases.state })
    .from(enforcementCases)
    .where(eq(enforcementCases.id, before.id))
  if (after === undefined || after.state === before.state) return
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action: 'enforcement.case_reopened',
      entityType: 'enforcement_case',
      entityId: before.id,
      before: { status: before.state, closedOn: before.closedOn },
      after: {
        status: after.state,
        reason: `A timely response dated ${formatCivilDate(input.receivedOn)} superseded the default order.`,
      },
    },
    signal,
  )
}
