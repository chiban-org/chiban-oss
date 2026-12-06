import { and, desc, eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { applications, clockAdjustments, clocks } from '@/db/schema'
import { clockApplicationId } from '@/features/clocks/clockOwner'
import type { OverrideStatus } from '@/features/parcels/aliasOverrides'

export type ClockAdjustmentRow = typeof clockAdjustments.$inferSelect & {
  ruleKey: string
  applicationId: string
  applicationNumber: string
  status: OverrideStatus
}

function statusOf(adjustmentSuperseded: boolean, clockStatus: string): OverrideStatus {
  if (adjustmentSuperseded) return 'superseded'
  if (clockStatus === 'superseded') return 'no_match'
  if (clockStatus !== 'running') return 'expired'
  return 'applied'
}

export async function listClockAdjustments(
  db: DbOrTx,
  signal: AbortSignal,
): Promise<ClockAdjustmentRow[]> {
  signal.throwIfAborted()
  const rows = await db
    .select({
      a: clockAdjustments,
      ruleKey: clocks.ruleKey,
      applicationId: clocks.caseId,
      applicationNumber: applications.number,
      clockStatus: clocks.status,
    })
    .from(clockAdjustments)
    .innerJoin(clocks, eq(clocks.id, clockAdjustments.clockId))
    .innerJoin(
      applications,
      and(eq(clocks.caseKind, 'application'), eq(applications.id, clocks.caseId)),
    )
    .orderBy(desc(clockAdjustments.createdAt), desc(clockAdjustments.id))
  return rows.map(({ a, ruleKey, applicationId, applicationNumber, clockStatus }) => ({
    ...a,
    ruleKey,
    applicationId: clockApplicationId({ id: a.clockId, applicationId }),
    applicationNumber,
    status: statusOf(a.supersededBy !== null, clockStatus),
  }))
}
