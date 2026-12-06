import { and, eq, inArray, isNull, lt } from 'drizzle-orm'
import { JOB_NAMES } from '@/constants/jobNames'
import type { Tx } from '@/db/client'
import { applications, clocks, relianceLinks } from '@/db/schema'
import { lockApplication } from '@/features/applications/lockApplication'
import {
  fireAutomaticOutcomes,
  type OperationOfLawSweep,
} from '@/features/applications/operationOfLaw'
import { transitionApplication } from '@/features/applications/transition'
import { enterDefaultFinalOrders } from '@/features/citations/defaultOrders'
import { clockApplicationId } from '@/features/clocks/clockOwner'
import { sweepLifecycleOutcomes } from '@/features/lifecycle/runner/sweep'
import {
  isActionDue,
  noticeOverdueClocks,
  warnClocksDueSoon,
} from '@/features/notifications/clockNotices'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'
import { recordSystemEvent } from '@/features/records/recordEvents'
import { townToday } from '@/features/town/today'
import { log } from '@/server/log'
import { type CivilDate, todayInTimeZone } from '@/types/civilDate'
import { ok } from '@/types/result'
import { defineJob, failKeepingWrites } from './defineJob'
import { expirePinnedPermit } from './expirePinned'

const SECONDS_PER_DAY = 86_400
const EXPIRABLE = ['issued', 'decided']
const SYSTEM_ACTOR = { kind: 'system', job: JOB_NAMES.CLOCKS_DAILY } as const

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

async function stillLapsed(
  tx: Tx,
  clockId: string,
  applicationId: string,
  today: CivilDate,
): Promise<boolean> {
  await lockApplication(tx, applicationId)
  const [live] = await tx.select().from(clocks).where(eq(clocks.id, clockId)).for('update')
  const [app] = await tx.select().from(applications).where(eq(applications.id, applicationId))
  return (
    live?.status === 'running' &&
    live.currentDue < today &&
    app !== undefined &&
    EXPIRABLE.includes(app.state)
  )
}

function expiresPermit(rule: ClockRule): boolean {
  return rule.consequence.kind === 'lapse' && rule.startEvent === 'permit_issued'
}

async function hasUnresolvedReliance(tx: Tx, applicationId: string): Promise<boolean> {
  const [open] = await tx
    .select({ id: relianceLinks.planningApplicationId })
    .from(relianceLinks)
    .where(
      and(eq(relianceLinks.varianceApplicationId, applicationId), isNull(relianceLinks.resolvedOn)),
    )
    .limit(1)
  return open !== undefined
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
    .select({
      clock: clocks,
      state: applications.state,
      rowVersion: applications.rowVersion,
      pinned: applications.lifecycleKey,
    })
    .from(clocks)
    .innerJoin(applications, eq(applications.id, clocks.applicationId))
    .where(and(eq(clocks.status, 'running'), lt(clocks.currentDue, today)))
  const failures: string[] = []
  for (const { clock, state, rowVersion, pinned } of past) {
    const rule = ruleByKey(pack, clock.ruleKey, clock.ruleVersion)
    if (rule.kind !== 'clock' || rule.clockType !== 'exercise_by') continue
    if (await hasUnresolvedReliance(tx, clockApplicationId(clock))) continue
    if (pinned !== null) {
      failures.push(...(await expireOnePinned(tx, clock, rule, today, signal)))
      continue
    }
    if (!EXPIRABLE.includes(state)) continue
    if (!(await stillLapsed(tx, clock.id, clockApplicationId(clock), today))) continue
    await tx.update(clocks).set({ status: 'lapsed' }).where(eq(clocks.id, clock.id))
    const moved = await transitionApplication(
      tx,
      SYSTEM_ACTOR,
      {
        applicationId: clockApplicationId(clock),
        to: 'expired',
        expectedRowVersion: rowVersion,
        onDate: today,
      },
      signal,
    )
    if (!moved.ok) {
      await tx.update(clocks).set({ status: 'running' }).where(eq(clocks.id, clock.id))
      failures.push(`${clock.applicationId}: ${JSON.stringify(moved.error)}`)
    } else if (expiresPermit(rule)) {
      await recordSystemEvent(
        tx,
        { kind: 'permit_expired', applicationId: clockApplicationId(clock) },
        today,
      )
    }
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

function logSweepLists(sweep: OperationOfLawSweep): void {
  if (sweep.noOutcome.length > 0) {
    log.info(`[clocks.daily] no outcome to fire: ${sweep.noOutcome.join(', ')}`)
  }
  if (sweep.feesDeferred.length > 0) {
    log.info(`[clocks.daily] fees deferred: ${sweep.feesDeferred.join(', ')}`)
  }
}

export const clocksDailyJob = defineJob<DailyPayload>({
  name: JOB_NAMES.CLOCKS_DAILY,
  intervalSeconds: SECONDS_PER_DAY,
  dedupKey: (p) =>
    p.today === undefined
      ? `clocks.daily.scheduled:${todayInTimeZone('UTC', new Date())}`
      : `clocks.daily:${p.today}`,
  handler: async (payload, ctx) => {
    await lockClosuresShared(ctx.db)
    const today = payload.today ?? (await townToday(ctx.db, new Date(), ctx.signal))
    const overdue = await markOverdue(ctx.db, today)
    const refusal = await fireAutomaticOutcomes(ctx.db, today, ctx.signal)
    const lifecycle = await sweepLifecycleOutcomes(ctx.db, today, ctx.signal)
    const defaults = await enterDefaultFinalOrders(ctx.db, today, ctx.signal)
    await markUnrecordedVoid(ctx.db, today, ctx.signal)
    await noticeOverdueClocks(ctx.db, overdue, ctx.signal)
    await warnClocksDueSoon(ctx.db, today, ctx.signal)
    const failures = await expireLapsedPermits(ctx.db, today, ctx.signal)
    logSweepLists(refusal)
    if (lifecycle.noOutcome.length > 0) {
      log.info(`[clocks.daily] lifecycle no outcome: ${lifecycle.noOutcome.join(', ')}`)
    }
    if (lifecycle.feesDeferred.length > 0) {
      log.info(`[clocks.daily] lifecycle fees deferred: ${lifecycle.feesDeferred.join(', ')}`)
    }
    if (refusal.failures.length > 0) {
      return failKeepingWrites(`refusal failed: ${refusal.failures.join('; ')}`)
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
