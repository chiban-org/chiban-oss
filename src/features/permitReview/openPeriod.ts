import { and, desc, eq, inArray } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { isRecurring, type RecurringClockRule } from '@/features/clocks/recurrence'
import { isIssuedApplication, lockApplicationState } from '@/features/lifecycle/applicationStanding'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack } from '@/features/packs/loadPack'
import { townToday } from '@/features/town/today'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type ReviewError =
  | 'forbidden'
  | 'not_found'
  | 'not_issued'
  | 'no_open_review'
  | 'future_date'
  | 'before_period'
  | 'period_changed'

export const PERIOD_CHANGED_COPY =
  'This review period was already closed by another entry. Reload the permit and check the review before recording again.'

export interface OpenReviewPeriod {
  clock: typeof clocks.$inferSelect
  rule: RecurringClockRule
}

export async function openReviewPeriod(
  tx: Tx,
  applicationId: string,
): Promise<OpenReviewPeriod | null> {
  const pack = loadPack()
  const open = await tx
    .select()
    .from(clocks)
    .where(and(clocksOfApplication(applicationId), inArray(clocks.status, ['running', 'overdue'])))
    .orderBy(desc(clocks.createdAt), desc(clocks.id))
    .for('update')
  for (const clock of open) {
    const rule = pack.rules.find((r) => r.key === clock.ruleKey && r.version === clock.ruleVersion)
    if (isRecurring(rule)) return { clock, rule }
  }
  return null
}

export async function lockedReviewPeriod(
  tx: Tx,
  input: { applicationId: string; expectedClockId: string; on: CivilDate },
  signal: AbortSignal,
  now: Date,
): Promise<Result<OpenReviewPeriod, ReviewError>> {
  await lockClosuresShared(tx)
  const locked = await lockApplicationState(tx, input.applicationId)
  if (locked === null) return err('not_found')
  if (!(await isIssuedApplication(tx, input.applicationId, locked.stateCategory))) {
    return err('not_issued')
  }
  const period = await openReviewPeriod(tx, input.applicationId)
  if (period === null) return err('no_open_review')
  if (period.clock.id !== input.expectedClockId) return err('period_changed')
  if (compareCivil(input.on, await townToday(tx, now, signal)) > 0) return err('future_date')
  if (compareCivil(input.on, period.clock.startDate as CivilDate) < 0) return err('before_period')
  return ok(period)
}
