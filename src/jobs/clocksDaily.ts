import { and, eq, inArray, lt, lte, or } from 'drizzle-orm'
import { JOB_NAMES } from '@/constants/jobNames'
import type { DbOrTx, Tx } from '@/db/client'
import { applications, clocks } from '@/db/schema'
import { clockApplicationId } from '@/features/clocks/clockOwner'
import { refreshDisclosuresForDay } from '@/features/disclosure/refresh'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { sweepEachCaseOnItsOwn } from '@/features/lifecycle/runner/sweep'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { runVocabularySweeps } from '@/features/lifecycle/vocabulary/sweeps'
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
import { byOwner, eachClockApart, stepApart } from './rowsApart'
import { hasUnresolvedReliance } from './unresolvedReliance'

const SECONDS_PER_DAY = 86_400

type ClockRow = typeof clocks.$inferSelect

const ownerOf = (clock: ClockRow): CaseRef => ({ kind: clock.caseKind, id: clock.caseId })

interface DailyPayload {
  today?: CivilDate
}

function pastDue(today: CivilDate, now: Date | undefined) {
  const byDate = lt(clocks.currentDue, today)
  if (now === undefined) return byDate
  return or(byDate, and(eq(clocks.currentDue, today), lte(clocks.dueAt, now)))
}

export async function markOverdue(
  db: DbOrTx,
  today: CivilDate,
  failures?: string[],
  noticeSignal?: AbortSignal,
  now?: Date,
): Promise<string[]> {
  const past = await db
    .select()
    .from(clocks)
    .where(and(eq(clocks.status, 'running'), pastDue(today, now)))
  const flipped: string[] = []
  const mark = async (sp: Tx, clock: ClockRow) => {
    if (!isActionDue(clock)) return
    await lockClosuresShared(sp)
    await lockCaseRow(sp, ownerOf(clock))
    const marked = await sp
      .update(clocks)
      .set({ status: 'overdue' })
      .where(and(eq(clocks.id, clock.id), eq(clocks.status, 'running'), pastDue(today, now)))
      .returning({ id: clocks.id })
    if (marked.length === 0) return
    if (noticeSignal !== undefined) await noticeOverdueClocks(sp, [clock.id], noticeSignal)
    flipped.push(clock.id)
  }
  await eachClockApart(db, [...past].sort(byOwner), mark, failures)
  return flipped
}

function expiresPermit(rule: ClockRule): boolean {
  return rule.consequence.kind === 'lapse' && rule.startEvent === 'permit_issued'
}

async function expireOnePinned(
  tx: Tx,
  clock: ClockRow,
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
  db: DbOrTx,
  today: CivilDate,
  signal: AbortSignal,
): Promise<string[]> {
  const pack = loadPack()
  const past = await db
    .select({ clock: clocks })
    .from(clocks)
    .innerJoin(
      applications,
      and(eq(clocks.caseKind, 'application'), eq(applications.id, clocks.caseId)),
    )
    .where(and(eq(clocks.status, 'running'), lt(clocks.currentDue, today)))
  const failures: string[] = []
  const expire = async (sp: Tx, clock: ClockRow) => {
    const rule = ruleByKey(pack, clock.ruleKey, clock.ruleVersion)
    if (rule.kind !== 'clock' || rule.clockType !== 'exercise_by') return
    if (await hasUnresolvedReliance(sp, clockApplicationId(clock))) return
    failures.push(...(await expireOnePinned(sp, clock, rule, today, signal)))
  }
  await eachClockApart(
    db,
    past.map((r) => r.clock),
    expire,
    failures,
  )
  return failures
}

export async function markUnrecordedVoid(
  db: DbOrTx,
  today: CivilDate,
  signal: AbortSignal,
  failures?: string[],
): Promise<{ voided: string[] }> {
  signal.throwIfAborted()
  const pack = loadPack()
  const voids = pack.rules.some(
    (r) => r.kind === 'clock' && r.consequence.kind === 'void_unless_recorded',
  )
  if (!voids) return { voided: [] }
  const past = await db
    .select()
    .from(clocks)
    .where(and(inArray(clocks.status, ['running', 'overdue']), lt(clocks.currentDue, today)))
  const voided: string[] = []
  const lapse = async (sp: Tx, clock: ClockRow) => {
    const rule = ruleByKey(pack, clock.ruleKey, clock.ruleVersion)
    if (rule.kind !== 'clock' || rule.consequence.kind !== 'void_unless_recorded') return
    await lockClosuresShared(sp)
    await lockCaseRow(sp, ownerOf(clock))
    const lapsed = await sp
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
    if (lapsed.length > 0 && !voided.includes(clock.caseId)) voided.push(clock.caseId)
  }
  await eachClockApart(db, [...past].sort(byOwner), lapse, failures)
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
    const now = new Date()
    const today = payload.today ?? (await townToday(ctx.db, now, ctx.signal))
    const lifecycle = await sweepEachCaseOnItsOwn(ctx.root, today, ctx.signal)
    const vocabulary = await runVocabularySweeps(ctx.root, today, ctx.signal)
    const clockFailures: string[] = [...vocabulary.failures]
    await markUnrecordedVoid(ctx.root, today, ctx.signal, clockFailures)
    await markOverdue(ctx.root, today, clockFailures, ctx.signal, now)
    const failures = await expireLapsedPermits(ctx.root, today, ctx.signal)
    await lockClosuresShared(ctx.db)
    await stepApart(
      ctx.db,
      'disclosures',
      (sp) => refreshDisclosuresForDay(sp, today, ctx.signal),
      clockFailures,
    )
    await stepApart(
      ctx.db,
      'due soon notices',
      (sp) => warnClocksDueSoon(sp, today, ctx.signal),
      clockFailures,
    )
    if (lifecycle.noOutcome.length > 0) {
      log.info(`[clocks.daily] no outcome to fire: ${lifecycle.noOutcome.join(', ')}`)
    }
    if (lifecycle.feesDeferred.length > 0) {
      log.info(`[clocks.daily] fees deferred: ${lifecycle.feesDeferred.join(', ')}`)
    }
    if (lifecycle.failures.length > 0) {
      return failKeepingWrites(`lifecycle outcome failed: ${lifecycle.failures.join('; ')}`)
    }
    if (failures.length > 0) return failKeepingWrites(`expiry failed: ${failures.join('; ')}`)
    if (clockFailures.length > 0) {
      return failKeepingWrites(`clock failed: ${clockFailures.join('; ')}`)
    }
    return ok(undefined)
  },
})
