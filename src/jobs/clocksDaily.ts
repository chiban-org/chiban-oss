import { and, eq, inArray, lt } from 'drizzle-orm'
import { JOB_NAMES } from '@/constants/jobNames'
import type { Tx } from '@/db/client'
import { applications, clocks } from '@/db/schema'
import { lockApplication } from '@/features/applications/lockApplication'
import { enterDefaultFinalOrders } from '@/features/citations/defaultOrders'
import { clockApplicationId } from '@/features/clocks/clockOwner'
import { sweepEachCaseOnItsOwn } from '@/features/lifecycle/runner/sweep'
import {
  isActionDue,
  noticeOverdueClocks,
  warnClocksDueSoon,
} from '@/features/notifications/clockNotices'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'
import { townToday } from '@/features/town/today'
import { log } from '@/server/log'
import { type CivilDate, todayInTimeZone } from '@/types/civilDate'
import { ok } from '@/types/result'
import { defineJob, failKeepingWrites } from './defineJob'
import { expirePinnedPermit } from './expirePinned'
import { hasUnresolvedReliance } from './unresolvedReliance'

const SECONDS_PER_DAY = 86_400

interface DailyPayload {
  today?: CivilDate
}

export async function markOverdue(tx: Tx, today: CivilDate): Promise<string[]> {
  const past = await tx
    .select()
    .from(clocks)
    .where(and(eq(clocks.status, 'running'), lt(clocks.currentDue, today)))
  const flipped: string[] = []
  for (const clock of past.filter(isActionDue)) {
    await lockApplication(tx, clockApplicationId(clock))
    const marked = await tx
      .update(clocks)
      .set({ status: 'overdue' })
      .where(
        and(eq(clocks.id, clock.id), eq(clocks.status, 'running'), lt(clocks.currentDue, today)),
      )
      .returning({ id: clocks.id })
    if (marked.length > 0) flipped.push(clock.id)
  }
  return flipped
}

function expiresPermit(rule: ClockRule): boolean {
  return rule.consequence.kind === 'lapse' && rule.startEvent === 'permit_issued'
}

async function expireOnePinned(
  tx: Tx,
  clock: typeof clocks.$inferSelect,
  rule: ClockRule,
  today: CivilDate,
  signal: AbortSignal,
): Promise<string[]> {
  const lapsed = {
    clockId: clock.id,
    applicationId: clockApplicationId(clock),
    recordsExpiry: expiresPermit(rule),
  }
  const expired = await expirePinnedPermit(tx, lapsed, today, signal)
  return expired.ok ? [] : [expired.error]
}

export async function expireLapsedPermits(
  tx: Tx,
  today: CivilDate,
  signal: AbortSignal,
): Promise<string[]> {
  const pack = loadPack()
  const past = await tx
    .select({ clock: clocks })
    .from(clocks)
    .innerJoin(
      applications,
      and(eq(clocks.caseKind, 'application'), eq(applications.id, clocks.caseId)),
    )
    .where(and(eq(clocks.status, 'running'), lt(clocks.currentDue, today)))
  const failures: string[] = []
  for (const { clock } of past) {
    const rule = ruleByKey(pack, clock.ruleKey, clock.ruleVersion)
    if (rule.kind !== 'clock' || rule.clockType !== 'exercise_by') continue
    if (await hasUnresolvedReliance(tx, clockApplicationId(clock))) continue
    failures.push(...(await expireOnePinned(tx, clock, rule, today, signal)))
  }
  return failures
}

export async function markUnrecordedVoid(
  tx: Tx,
  today: CivilDate,
  signal: AbortSignal,
): Promise<{ voided: string[] }> {
  signal.throwIfAborted()
  const pack = loadPack()
  const voids = pack.rules.some(
    (r) => r.kind === 'clock' && r.consequence.kind === 'void_unless_recorded',
  )
  if (!voids) return { voided: [] }
  const past = await tx
    .select()
    .from(clocks)
    .where(and(inArray(clocks.status, ['running', 'overdue']), lt(clocks.currentDue, today)))
  const voided: string[] = []
  for (const clock of past) {
    const rule = ruleByKey(pack, clock.ruleKey, clock.ruleVersion)
    if (rule.kind !== 'clock' || rule.consequence.kind !== 'void_unless_recorded') continue
    await lockApplication(tx, clockApplicationId(clock))
    const lapsed = await tx
      .update(clocks)
      .set({ status: 'lapsed' })
      .where(
        and(
          eq(clocks.id, clock.id),
          inArray(clocks.status, ['running', 'overdue']),
          lt(clocks.currentDue, today),
        ),
      )
      .returning({ id: clocks.id })
    if (lapsed.length > 0 && !voided.includes(clockApplicationId(clock)))
      voided.push(clockApplicationId(clock))
  }
  return { voided }
}

export const clocksDailyJob = defineJob<DailyPayload>({
  name: JOB_NAMES.CLOCKS_DAILY,
  intervalSeconds: SECONDS_PER_DAY,
  dedupKey: (p) =>
    p.today === undefined
      ? `clocks.daily.scheduled:${todayInTimeZone('UTC', new Date())}`
      : `clocks.daily:${p.today}`,
  handler: async (payload, ctx) => {
    const today = payload.today ?? (await townToday(ctx.db, new Date(), ctx.signal))
    const lifecycle = await sweepEachCaseOnItsOwn(ctx.root, today, ctx.signal)
    await lockClosuresShared(ctx.db)
    const overdue = await markOverdue(ctx.db, today)
    const defaults = await enterDefaultFinalOrders(ctx.db, today, ctx.signal)
    await markUnrecordedVoid(ctx.db, today, ctx.signal)
    await noticeOverdueClocks(ctx.db, overdue, ctx.signal)
    await warnClocksDueSoon(ctx.db, today, ctx.signal)
    const failures = await expireLapsedPermits(ctx.db, today, ctx.signal)
    if (lifecycle.noOutcome.length > 0) {
      log.info(`[clocks.daily] no outcome to fire: ${lifecycle.noOutcome.join(', ')}`)
    }
    if (lifecycle.feesDeferred.length > 0) {
      log.info(`[clocks.daily] fees deferred: ${lifecycle.feesDeferred.join(', ')}`)
    }
    if (lifecycle.failures.length > 0) {
      return failKeepingWrites(`lifecycle outcome failed: ${lifecycle.failures.join('; ')}`)
    }
    if (defaults.failures.length > 0) {
      return failKeepingWrites(`citation default failed: ${defaults.failures.join('; ')}`)
    }
    if (failures.length > 0) return failKeepingWrites(`expiry failed: ${failures.join('; ')}`)
    return ok(undefined)
  },
})
