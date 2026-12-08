import { and, eq, inArray, lt } from 'drizzle-orm'
import { JOB_NAMES } from '@/constants/jobNames'
import type { Tx } from '@/db/client'
import { applications, clocks, recordEvents } from '@/db/schema'
import { finality } from '@/features/appeals/finality'
import { lockApplication } from '@/features/applications/lockApplication'
import { recordFinalApproval } from '@/features/boards/exercise'
import { firesPinnedLifecycleOutcome } from '@/features/lifecycle/runner/sweepCandidates'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { ok } from '@/types/result'
import { defineJob, failKeepingWrites } from './defineJob'
import { byOwner, eachClockApart } from './rowsApart'

const SECONDS_PER_DAY = 86_400
const SYSTEM_ACTOR = { kind: 'system', job: JOB_NAMES.APPEALS_DAILY } as const

interface DailyPayload {
  today?: CivilDate
}

type ClockRow = typeof clocks.$inferSelect

async function lockOwner(tx: Tx, clock: ClockRow): Promise<void> {
  if (clock.caseKind === 'application') await lockApplication(tx, clock.caseId)
  else await lockCaseRow(tx, { kind: clock.caseKind, id: clock.caseId })
}

async function lapseOne(tx: Tx, clock: ClockRow, today: CivilDate): Promise<boolean> {
  const rule = ruleByKey(loadPack(), clock.ruleKey, clock.ruleVersion)
  if (rule.kind !== 'clock' || rule.clockType !== 'filing_window') return false
  if (await firesPinnedLifecycleOutcome(tx, clock)) return false
  await lockOwner(tx, clock)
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
  return lapsed.length > 0
}

async function lapseEndedWindows(tx: Tx, today: CivilDate, failures: string[]): Promise<string[]> {
  const past = await tx
    .select()
    .from(clocks)
    .where(and(inArray(clocks.status, ['running', 'overdue']), lt(clocks.currentDue, today)))
  const touched = new Set<string>()
  const lapse = async (sp: Tx, clock: ClockRow) => {
    if ((await lapseOne(sp, clock, today)) && clock.caseKind === 'application') {
      touched.add(clock.caseId)
    }
  }
  await eachClockApart(tx, [...past].sort(byOwner), lapse, failures)
  return [...touched]
}

async function recordExpiry(tx: Tx, applicationId: string, today: CivilDate): Promise<boolean> {
  const [app] = await tx.select().from(applications).where(eq(applications.id, applicationId))
  if (app === undefined) return false
  const [existing] = await tx
    .select({ id: recordEvents.id })
    .from(recordEvents)
    .where(
      and(
        eq(recordEvents.applicationId, applicationId),
        eq(recordEvents.kind, 'appeal_period_expired'),
      ),
    )
  if (existing !== undefined) return false
  await tx.insert(recordEvents).values({
    projectId: app.projectId,
    applicationId,
    kind: 'appeal_period_expired',
    occurredOn: today,
    recordedByKind: 'system',
  })
  return true
}

export async function closeAppealPeriods(
  tx: Tx,
  today: CivilDate,
  signal: AbortSignal,
): Promise<{ closed: string[]; failures: string[] }> {
  const closed: string[] = []
  const failures: string[] = []
  for (const applicationId of await lapseEndedWindows(tx, today, failures)) {
    const result = await finality(tx, applicationId, today, signal)
    if (!result.final) continue
    if (await recordExpiry(tx, applicationId, today)) closed.push(applicationId)
    if (result.finalOn !== null) {
      await recordFinalApproval(
        tx,
        SYSTEM_ACTOR,
        { applicationId, finalOn: result.finalOn },
        signal,
        today,
      )
    }
  }
  return { closed, failures }
}

export const appealsDailyJob = defineJob<DailyPayload>({
  name: JOB_NAMES.APPEALS_DAILY,
  intervalSeconds: SECONDS_PER_DAY,
  dedupKey: (p) => `appeals.daily:${p.today ?? 'scheduled'}`,
  handler: async (payload, ctx) => {
    await lockClosuresShared(ctx.db)
    const today = payload.today ?? (await townToday(ctx.db, new Date(), ctx.signal))
    const { failures } = await closeAppealPeriods(ctx.db, today, ctx.signal)
    if (failures.length > 0)
      return failKeepingWrites(`appeal expiry failed: ${failures.join('; ')}`)
    return ok(undefined)
  },
})
