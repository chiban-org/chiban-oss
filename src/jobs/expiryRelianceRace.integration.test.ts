import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, relianceLinks } from '@/db/schema'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import { expireLapsedPermits } from '@/jobs/clocksDaily'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { issuedPermit, publishReviewlessPermit } from '@/test/laterCallerFixtures'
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

describe('the expiry sweep and a reliance link recorded while it runs', () => {
  it('leaves the permit issued when the link commits before the sweep locks the case', async () => {
    const permit = await issuedPermit(handle.db, world)
    const planning = await makeApplication(handle.db, world, {}, at('2027-05-03'))
    const clerk = await holdOpen(handle.db, async (tx) => {
      await tx.select().from(applications).where(eq(applications.id, permit.id)).for('update')
      await tx.insert(relianceLinks).values({
        varianceApplicationId: permit.id,
        planningApplicationId: planning.applicationId,
      })
    })
    const sweeping = handle.db.transaction((tx) =>
      expireLapsedPermits(tx, '2027-09-13' as CivilDate, signal),
    )
    const waited = await blockedOrSettled(handle.db, sweeping)
    await clerk.commit()
    expect(await sweeping).toEqual([])
    expect(waited).toBe('blocked')
    expect(await loadCaseRow(handle.db, permit)).toMatchObject({ state: 'issued' })
  })
})
