import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applicationMunicipalities, applications } from '@/db/schema'
import { setApplicationMunicipalities } from '@/features/boards/applicationMunicipalities'
import {
  type BoardWorld,
  publishRegionalContacts,
  setupBoardWorld,
  submitBoardApplication,
} from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { categoryOfStateKey } from '@/test/stateKeyCategory'

const signal = new AbortController().signal
let handle: TestDb
let world: BoardWorld
let applicationId: string

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db)
  applicationId = await submitBoardApplication(handle.db, world, world.pbTypeKey, '2027-03-24')
  await publishRegionalContacts(handle.db, world)
})
afterEach(async () => {
  await handle.drop()
})

describe('setApplicationMunicipalities', () => {
  it('replaces the list with the municipalities given', async () => {
    await setApplicationMunicipalities(
      handle.db,
      world.staff,
      {
        applicationId,
        municipalities: [
          { key: 'pine_river', relation: 'abutting' },
          { key: 'dunmore', relation: 'includes' },
        ],
      },
      signal,
    )
    const second = await setApplicationMunicipalities(
      handle.db,
      world.staff,
      { applicationId, municipalities: [{ key: 'dunmore', relation: 'abutting' }] },
      signal,
    )
    expect(second.ok).toBe(true)
    const rows = await handle.db.select().from(applicationMunicipalities)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ municipalityKey: 'dunmore', relation: 'abutting' })
  })

  it('refuses a municipality the town has not listed and keeps the earlier list', async () => {
    await setApplicationMunicipalities(
      handle.db,
      world.staff,
      { applicationId, municipalities: [{ key: 'dunmore', relation: 'abutting' }] },
      signal,
    )
    expect(
      await setApplicationMunicipalities(
        handle.db,
        world.staff,
        {
          applicationId,
          municipalities: [
            { key: 'pine_river', relation: 'abutting' },
            { key: 'forged_town', relation: 'includes' },
          ],
        },
        signal,
      ),
    ).toEqual({ ok: false, error: 'unknown_municipality' })
    const rows = await handle.db.select().from(applicationMunicipalities)
    expect(rows.map((r) => r.municipalityKey)).toEqual(['dunmore'])
  })

  it('refuses a reviewer and a closed application', async () => {
    expect(
      await setApplicationMunicipalities(
        handle.db,
        world.reviewer,
        { applicationId, municipalities: [] },
        signal,
      ),
    ).toEqual({ ok: false, error: 'forbidden' })
    await handle.db
      .update(applications)
      .set({ state: 'closed', stateCategory: categoryOfStateKey('closed') })
      .where(eq(applications.id, applicationId))
    expect(
      await setApplicationMunicipalities(
        handle.db,
        world.staff,
        { applicationId, municipalities: [] },
        signal,
      ),
    ).toEqual({ ok: false, error: 'application_closed' })
  })
})
