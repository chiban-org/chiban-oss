import { and, eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, clocks } from '@/db/schema'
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
})
