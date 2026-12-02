import { eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { clocks, type permitReviews } from '@/db/schema'
import { lockApplication } from '@/features/applications/lockApplication'
import { isRecurring, startNextPeriod } from '@/features/clocks/recurrence'
import { loadPack } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'

export async function restartAfterReview(
  tx: Tx,
  review: typeof permitReviews.$inferSelect,
  signal: AbortSignal,
): Promise<CivilDate | null> {
  if ((await lockApplication(tx, review.applicationId)) !== 'issued') return null
  const [period] = await tx.select().from(clocks).where(eq(clocks.id, review.clockId))
  const rule = loadPack().rules.find(
    (r) => r.key === period?.ruleKey && r.version === period.ruleVersion,
  )
  if (!isRecurring(rule)) return null
  const next = await startNextPeriod(
    tx,
    { applicationId: review.applicationId, rule, from: review.reviewedOn as CivilDate },
    signal,
  )
  const [started] = await tx
    .select({ due: clocks.currentDue })
    .from(clocks)
    .where(eq(clocks.id, next))
  return (started?.due ?? null) as CivilDate | null
}
