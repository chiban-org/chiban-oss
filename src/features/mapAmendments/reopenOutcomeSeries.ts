import { and, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { recordEvents, retentionAssignments } from '@/db/schema'
import { applicationRecordIds } from '@/features/records/assignments'
import type { CivilDate } from '@/types/civilDate'

async function restoreReplaced(tx: Tx, live: typeof retentionAssignments.$inferSelect) {
  const [replaced] = await tx
    .select()
    .from(retentionAssignments)
    .where(
      and(
        eq(retentionAssignments.recordKind, live.recordKind),
        eq(retentionAssignments.recordId, live.recordId),
        isNotNull(retentionAssignments.supersededAt),
      ),
    )
    .orderBy(desc(retentionAssignments.assignedAt))
    .limit(1)
  await tx
    .update(retentionAssignments)
    .set({ supersededAt: new Date() })
    .where(eq(retentionAssignments.id, live.id))
  if (replaced === undefined) return
  await tx
    .update(retentionAssignments)
    .set({ supersededAt: null })
    .where(eq(retentionAssignments.id, replaced.id))
}

export async function reopenOutcomeSeries(
  tx: Tx,
  applicationId: string,
  deniedOn: CivilDate,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted()
  await tx
    .delete(recordEvents)
    .where(
      and(
        eq(recordEvents.applicationId, applicationId),
        eq(recordEvents.kind, 'application_denied'),
        eq(recordEvents.occurredOn, deniedOn),
      ),
    )
  await tx.execute(sql`select pg_advisory_xact_lock_shared(hashtext('records.disposition'))`)
  const live = await tx
    .select()
    .from(retentionAssignments)
    .where(
      and(
        isNull(retentionAssignments.supersededAt),
        eq(retentionAssignments.reason, 'outcome'),
        inArray(retentionAssignments.recordId, await applicationRecordIds(tx, applicationId)),
      ),
    )
  for (const row of live) await restoreReplaced(tx, row)
}
