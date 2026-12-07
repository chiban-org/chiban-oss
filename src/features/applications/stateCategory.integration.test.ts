import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeApplication } from '@/test/applicationFixtures'
import { makeTestDb } from '@/test/db'
import { makeSiteReview, move, openSiteReview, setupLifecycleWorld } from '@/test/lifecycleFixtures'

describe('state_category', () => {
  it('creates a pinned draft in intake and writes the category of each pinned state', async () => {
    const handle = await makeTestDb()
    try {
      const world = await setupLifecycleWorld(handle.db)
      const { applicationId } = await makeSiteReview(handle.db, world)
      const read = async () =>
        (
          await handle.db
            .select({ state: applications.state, stateCategory: applications.stateCategory })
            .from(applications)
            .where(eq(applications.id, applicationId))
        )[0]
      expect(await read()).toEqual({ state: 'draft', stateCategory: 'intake' })
      const ref = await openSiteReview(handle.db, world, '2027-03-02')
      expect(
        (
          await handle.db
            .select({ c: applications.stateCategory })
            .from(applications)
            .where(eq(applications.id, ref.id))
        )[0],
      ).toEqual({ c: 'intake' })
      await move(handle.db, world, ref, 'take_up', {}, '2027-03-03')
      expect(
        (
          await handle.db
            .select({ s: applications.state, c: applications.stateCategory })
            .from(applications)
            .where(eq(applications.id, ref.id))
        )[0],
      ).toEqual({ s: 'before_land_board', c: 'open' })
      const placed = await makeApplication(
        handle.db,
        world,
        { state: 'turned_down' },
        undefined,
        'SR',
      )
      expect(
        (
          await handle.db
            .select({ c: applications.stateCategory })
            .from(applications)
            .where(eq(applications.id, placed.applicationId))
        )[0],
      ).toEqual({ c: 'closed_denied' })
    } finally {
      setActivePackForTest(null)
      await handle.drop()
    }
  })
})
