import { desc, eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { clocks, permitReviewHearings, permitReviews } from '@/db/schema'
import { isRecurring, startNextPeriod } from '@/features/clocks/recurrence'
import { isIssuedApplication, lockApplicationState } from '@/features/lifecycle/applicationStanding'
import { loadPack } from '@/features/packs/loadPack'
import { openReviewPeriod } from '@/features/permitReview/openPeriod'
import type { CivilDate } from '@/types/civilDate'

async function startPeriodAfter(
  tx: Tx,
  review: typeof permitReviews.$inferSelect,
  signal: AbortSignal,
): Promise<CivilDate | null> {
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

export async function restartAfterReview(
  tx: Tx,
  review: typeof permitReviews.$inferSelect,
  signal: AbortSignal,
): Promise<CivilDate | null> {
  const locked = await lockApplicationState(tx, review.applicationId)
  if (locked === null) return null
  if (!(await isIssuedApplication(tx, review.applicationId, locked.stateCategory))) return null
  return await startPeriodAfter(tx, review, signal)
}

function survived(hearing: typeof permitReviewHearings.$inferSelect | undefined): boolean {
  if (hearing?.boardDecidedOn == null) return false
  return hearing.authorizesRevocation === false || hearing.officialAction === 'not_revoked'
}

export async function restoreReviewPeriodOnReinstatement(
  tx: Tx,
  applicationId: string,
  signal: AbortSignal,
): Promise<void> {
  if (!loadPack().rules.some(isRecurring)) return
  const [latest] = await tx
    .select()
    .from(permitReviews)
    .where(eq(permitReviews.applicationId, applicationId))
    .orderBy(desc(permitReviews.reviewedOn), desc(permitReviews.createdAt))
    .limit(1)
  if (latest?.result !== 'not_compliant') return
  const [hearing] = await tx
    .select()
    .from(permitReviewHearings)
    .where(eq(permitReviewHearings.reviewId, latest.id))
  if (!survived(hearing)) return
  if ((await openReviewPeriod(tx, applicationId)) !== null) return
  await startPeriodAfter(tx, latest, signal)
}
