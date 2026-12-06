import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import { applyTransition } from '@/features/applications/transition'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeSiteReview, move, openSiteReview, setupLifecycleWorld } from '@/test/lifecycleFixtures'
import { NH_CORE_VARIANT } from '@/test/packs/nhCoreVariant'
import { CORE_STATE_CATEGORY, CORE_STATES, type CoreState } from './states'

const signal = new AbortController().signal

function backfillCase(): string {
  const dir = path.join(process.cwd(), 'drizzle')
  const file = readdirSync(dir).find(
    (f) =>
      f.endsWith('.sql') &&
      readFileSync(path.join(dir, f), 'utf8').includes('state_category = CASE'),
  )
  const body = readFileSync(path.join(dir, file ?? ''), 'utf8')
  const start = body.indexOf('CASE state')
  return body.slice(start, body.indexOf('END', start) + 3)
}

describe('state_category', () => {
  it.each([
    ['draft', 'intake'],
    ['submitted', 'intake'],
    ['under_review', 'open'],
    ['decided', 'decided'],
    ['issued', 'active'],
    ['suspended', 'active'],
    ['closed', 'closed_approved'],
    ['denied', 'closed_denied'],
    ['withdrawn', 'closed_other'],
    ['expired', 'closed_other'],
  ])('maps %s to %s', (state, category) =>
    expect(CORE_STATE_CATEGORY[state as CoreState]).toBe(category))

  describe('on the database', () => {
    let handle: TestDb
    let world: PermitWorld

    beforeEach(async () => {
      setActivePackForTest(NH_CORE_VARIANT)
      handle = await makeTestDb()
      world = await setupPermitWorld(handle.db)
    })
    afterEach(async () => {
      setActivePackForTest(null)
      await handle.drop()
    })

    async function rowOf(id: string) {
      const [row] = await handle.db
        .select({ state: applications.state, stateCategory: applications.stateCategory })
        .from(applications)
        .where(eq(applications.id, id))
      return row
    }

    it('writes the category with every core move', async () => {
      const { applicationId } = await makeApplication(handle.db, world, { state: 'submitted' })
      expect(await rowOf(applicationId)).toEqual({ state: 'submitted', stateCategory: 'intake' })
      const moved = await handle.db.transaction((tx) =>
        applyTransition(
          tx,
          world.staff,
          { applicationId, to: 'withdrawn', expectedRowVersion: 1 },
          signal,
        ),
      )
      expect(moved.ok).toBe(true)
      expect(await rowOf(applicationId)).toEqual({
        state: 'withdrawn',
        stateCategory: 'closed_other',
      })
    })

    it('maps every core state in the migration as CORE_STATE_CATEGORY does', async () => {
      const values = CORE_STATES.map((s) => `('${s}')`).join(', ')
      const rows = await handle.db.execute<{ state: string; category: string }>(
        sql.raw(`select state, ${backfillCase()} as category from (values ${values}) v(state)`),
      )
      expect(Object.fromEntries(rows.rows.map((r) => [r.state, r.category]))).toEqual(
        CORE_STATE_CATEGORY,
      )
    })
  })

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
