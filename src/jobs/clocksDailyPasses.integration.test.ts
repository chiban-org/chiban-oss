import { and, eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applications, clocks, notificationOutbox } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import { clocksDailyJob } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  filedCase,
  issuedPermit,
  playTo,
  publishReviewlessPermit,
} from '@/test/laterCallerFixtures'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import { XX_INTAKE_LIFECYCLES } from '@/test/packs/xx/intakeLifecycles'
import type { CivilDate } from '@/types/civilDate'

const failLaterStep = vi.hoisted(() => ({ on: false }))
const failNotice = vi.hoisted(() => ({ on: false }))

vi.mock('@/features/notifications/clockNotices', async (original) => {
  const real = await original<typeof import('@/features/notifications/clockNotices')>()
  return {
    ...real,
    noticeOverdueClocks: (...args: Parameters<typeof real.noticeOverdueClocks>) =>
      failNotice.on
        ? Promise.reject(new Error('outbox refused'))
        : real.noticeOverdueClocks(...args),
  }
})

vi.mock('@/features/disclosure/refresh', async (original) => {
  const real = await original<typeof import('@/features/disclosure/refresh')>()
  return {
    ...real,
    refreshDisclosuresForDay: (...args: Parameters<typeof real.refreshDisclosuresForDay>) =>
      failLaterStep.on
        ? Promise.reject(new Error('disclosures failed'))
        : real.refreshDisclosuresForDay(...args),
  }
})

const signal = new AbortController().signal
const COMPLETENESS = 'xx.bp.completeness'
const AFTER_VALIDITY = '2027-09-13'
let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_INTAKE_LIFECYCLES)
  await publishReviewlessPermit(handle.db, world)
})

afterEach(async () => {
  failLaterStep.on = false
  failNotice.on = false
  setActivePackForTest(null)
  await handle.drop()
})

async function rowIsFree(id: string): Promise<boolean> {
  try {
    await handle.db.transaction((tx) =>
      tx.execute(sql`select id from ${applications} where id = ${id} for update nowait`),
    )
    return true
  } catch {
    return false
  }
}

const completenessOf = async (ref: CaseRef) =>
  (await clocksForCase(handle.db, ref)).find((c) => c.ruleKey === COMPLETENESS)?.status

const overdueNotices = async (applicationId: string) =>
  await handle.db
    .select({ id: notificationOutbox.id })
    .from(notificationOutbox)
    .where(
      and(
        eq(notificationOutbox.applicationId, applicationId),
        eq(notificationOutbox.event, 'clock_overdue'),
      ),
    )

describe('the daily job and a case locked by another writer', () => {
  it('commits the overdue case before the expiry pass waits for the locked permit', async () => {
    const permit = await issuedPermit(handle.db, world)
    await handle.db
      .update(clocks)
      .set({ status: 'met', metOn: '2027-03-03' })
      .where(and(eq(clocks.caseId, permit.id), eq(clocks.ruleKey, COMPLETENESS)))
    const overdue = await filedCase(handle.db, world, 'REV')
    await playTo(handle.db, world, overdue, ['complete'])
    const writer = await holdOpen(handle.db, (tx) =>
      tx.execute(sql`select id from ${applications} where id = ${permit.id} for update`),
    )
    const job = runJob(handle.db, clocksDailyJob, { today: AFTER_VALIDITY as CivilDate }, signal)
    const waited = await blockedOrSettled(handle.db, job)
    const overdueFree = await rowIsFree(overdue.id)
    const overdueStatus = await completenessOf(overdue)
    await writer.commit()
    expect(await job).toEqual({ ok: true, value: undefined })
    expect({ waited, overdueFree, overdueStatus }).toEqual({
      waited: 'blocked',
      overdueFree: true,
      overdueStatus: 'overdue',
    })
    expect(await loadCaseRow(handle.db, permit)).toMatchObject({ state: 'expired' })
  })

  it('keeps the overdue notice with the overdue mark when a later step fails', async () => {
    const filed = await filedCase(handle.db, world, 'REV')
    await playTo(handle.db, world, filed, ['complete'])
    failLaterStep.on = true
    const failed = await runJob(
      handle.db,
      clocksDailyJob,
      { today: '2027-04-05' as CivilDate },
      signal,
    )
    expect(failed).toMatchObject({
      ok: false,
      error: expect.stringContaining('disclosures failed'),
    })
    expect(await completenessOf(filed)).toBe('overdue')
    expect((await overdueNotices(filed.id)).length).toBeGreaterThan(0)
  })

  it('leaves the clock running when its overdue notice cannot be queued, so a rerun sends it', async () => {
    const filed = await filedCase(handle.db, world, 'REV')
    await playTo(handle.db, world, filed, ['complete'])
    const run = () =>
      runJob(handle.db, clocksDailyJob, { today: '2027-04-05' as CivilDate }, signal)
    failNotice.on = true
    expect((await run()).ok).toBe(false)
    expect(await completenessOf(filed)).toBe('running')
    failNotice.on = false
    expect(await run()).toEqual({ ok: true, value: undefined })
    expect(await completenessOf(filed)).toBe('overdue')
    expect((await overdueNotices(filed.id)).length).toBeGreaterThan(0)
  })
})
