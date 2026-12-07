import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, caseLinks } from '@/db/schema'
import { linkReliance, recordRelianceResolution } from '@/features/boards/exercise'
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
import { withVarianceReliance, XX_RELIES_ON_VARIANCE } from '@/test/packs/xx/varianceGate'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, withVarianceReliance(XX_INTAKE_LIFECYCLES))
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
      await tx.insert(caseLinks).values({
        linkKind: XX_RELIES_ON_VARIANCE,
        fromKind: 'application',
        fromId: planning.applicationId,
        toKind: 'application',
        toId: permit.id,
        createdOn: '2027-05-03',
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

describe('the expiry sweep and a permit another application relies on', () => {
  async function relied() {
    const permit = await issuedPermit(handle.db, world)
    const planning = await makeApplication(handle.db, world, {}, at('2027-05-03'))
    const input = {
      varianceApplicationId: permit.id,
      planningApplicationId: planning.applicationId,
    }
    expect(await linkReliance(handle.db, world.staff, input, signal)).toMatchObject({ ok: true })
    return { permit, input }
  }

  async function sweep() {
    return await handle.db.transaction((tx) =>
      expireLapsedPermits(tx, '2027-09-13' as CivilDate, signal),
    )
  }

  it('keeps the permit from expiring while the reliance is unresolved', async () => {
    const { permit } = await relied()
    expect(await sweep()).toEqual([])
    expect(await loadCaseRow(handle.db, permit)).toMatchObject({ state: 'issued' })
  })

  it('lets the permit expire once the reliance is resolved', async () => {
    const { permit, input } = await relied()
    const resolved = await recordRelianceResolution(
      handle.db,
      world.staff,
      { ...input, resolvedOn: '2027-06-01' as CivilDate },
      signal,
    )
    expect(resolved).toMatchObject({ ok: true })
    expect(await sweep()).toEqual([])
    expect(await loadCaseRow(handle.db, permit)).toMatchObject({ state: 'expired' })
  })
})
