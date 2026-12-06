import { KY_MAP_AMENDMENT_PLAN } from '@packs/ky/scenarios/mapAmendmentCases'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, reviewAssignments } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import { countWorkQueue, listWorkQueue, type WorkQueueFilters } from '@/features/queue/workQueue'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeUser } from '@/test/factories'
import { atSuiteTime, useSuiteClock } from '@/test/packSuite/clock'
import { transmitted } from '@/test/packSuite/mapAmendments'
import type { SuiteWorld } from '@/test/packSuite/world'
import { setupRunnerAmongCore } from '@/test/runnerAmongCoreWorld'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const REVIEWS_BACK: WorkQueueFilters = { flags: ['reviewed'] }
const TODAY = '2027-03-16' as CivilDate

let handle: TestDb
let world: SuiteWorld
let ma: string
let bp: string

useSuiteClock()
beforeEach(async () => {
  handle = await makeTestDb()
  ;({ world, ma, bp } = await setupRunnerAmongCore(handle.db))
  for (const applicationId of [ma, bp]) await reviewedBack(applicationId)
})

async function reviewedBack(applicationId: string): Promise<void> {
  await handle.db.insert(reviewAssignments).values({
    applicationId,
    reviewerUserId: await makeUser(handle.db, { role: 'reviewer' }),
    assignedBy: world.staff.userId,
    status: 'signed_off',
  })
}
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function reviewsBack() {
  const now = atSuiteTime(TODAY)
  const page = await listWorkQueue(
    handle.db,
    world.staff,
    { filters: REVIEWS_BACK, limit: 50 },
    signal,
    now,
  )
  const [count] = await countWorkQueue(handle.db, world.staff, [REVIEWS_BACK], TODAY, signal)
  return { ids: page.rows.map((r) => r.applicationId).sort(), count }
}

describe('reviews back, ready to decide, among Kentucky cases', () => {
  it('leaves out a map amendment awaiting transmittal, which no one can decide yet', async () => {
    expect(await reviewsBack()).toEqual({ ids: [bp], count: 1 })
  })

  it('counts the map amendment once it is with the legislative body', async () => {
    await transmitted(handle.db, world, KY_MAP_AMENDMENT_PLAN, ma)
    expect(await reviewsBack()).toEqual({ ids: [bp, ma].sort(), count: 2 })
  })

  it('still counts an unpinned permit under review, as core did', async () => {
    const [pinned] = await handle.db
      .select({ lifecycleKey: applications.lifecycleKey })
      .from(applications)
      .where(eq(applications.id, bp))
    expect(pinned?.lifecycleKey).not.toBeNull()
    await handle.db
      .update(applications)
      .set({ lifecycleKey: null, lifecycleVersion: null })
      .where(eq(applications.id, bp))
    expect(await reviewsBack()).toEqual({ ids: [bp], count: 1 })
  })
})
