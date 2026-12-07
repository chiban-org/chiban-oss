import { eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { hearings } from '@/db/schema'
import { lockApplication } from '@/features/applications/lockApplication'
import { hearingApplicationId } from '@/features/hearings/hearingApplication'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'

export async function lockHearingAfterOwner(
  tx: Tx,
  hearingId: string,
): Promise<typeof hearings.$inferSelect | null> {
  const [owner] = await tx
    .select({
      caseKind: hearings.caseKind,
      caseId: hearings.caseId,
      applicationId: hearings.applicationId,
    })
    .from(hearings)
    .where(eq(hearings.id, hearingId))
  if (owner === undefined) return null
  if (owner.caseKind === 'application') await lockApplication(tx, hearingApplicationId(owner))
  else await lockCaseRow(tx, { kind: owner.caseKind, id: owner.caseId })
  const [hearing] = await tx.select().from(hearings).where(eq(hearings.id, hearingId)).for('update')
  return hearing ?? null
}
