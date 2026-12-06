import { and, eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { lockClosuresExclusive } from '@/features/officeClosures/closureLock'
import { setActivePackForTest } from '@/features/packs/registry'
import { clocksDailyJob } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { issuedPermit, publishReviewlessPermit } from '@/test/laterCallerFixtures'
import { runWhileApplicationLocked } from '@/test/lockOrder'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import { XX_INTAKE_LIFECYCLES } from '@/test/packs/xx/intakeLifecycles'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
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

async function caseRowIsFree(applicationId: string): Promise<boolean> {
  try {
    await handle.db.transaction((tx) =>
      tx.execute(sql`select id from applications where id = ${applicationId} for update nowait`),
    )
    return true
  } catch {
    return false
  }
}

describe('the expiry sweep takes the application lock first', () => {
  it('leaves the exercise clock free for a holder of the application lock', async () => {
    const permit = await issuedPermit(handle.db, world)
    const outcome = await runWhileApplicationLocked(
      handle.db,
      permit.id,
      () => runJob(handle.db, clocksDailyJob, { today: '2027-09-13' as CivilDate }, signal),
      (tx) =>
        tx
          .select({ id: clocks.id })
          .from(clocks)
          .where(and(eq(clocks.caseId, permit.id), eq(clocks.ruleKey, 'xx.bp.validity')))
          .for('update', { skipLocked: true }),
    )
    expect({
      finishedWhileLocked: outcome.finishedWhileLocked,
      rowFreeToHolder: outcome.rowFreeToHolder,
    }).toEqual({ finishedWhileLocked: false, rowFreeToHolder: true })
  })

  it('waits for an office closure edit before it locks the case', async () => {
    const permit = await issuedPermit(handle.db, world)
    const closure = await holdOpen(handle.db, (tx) => lockClosuresExclusive(tx))
    const running = runJob(handle.db, clocksDailyJob, { today: '2027-09-13' as CivilDate }, signal)
    const waited = await blockedOrSettled(handle.db, running)
    const free = await caseRowIsFree(permit.id)
    await closure.commit()
    expect(await running).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })
})
