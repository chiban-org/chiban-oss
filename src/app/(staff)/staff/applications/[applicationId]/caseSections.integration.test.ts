import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { recommendedCase, transmittedCase } from '@/test/casePanelFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { loadCaseSections } from './caseSections'

let handle: TestDb
let world: MapAmendmentWorld

const offered = async (applicationId: string) =>
  (
    await loadCaseSections(
      { db: handle.db, actor: world.staff, signal: new AbortController().signal },
      applicationId,
    )
  )?.legislative?.offersHearing

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the council hearing form on the staff page', () => {
  it('is not offered before the case is sent to the legislative body', async () => {
    expect(await offered(await recommendedCase(handle.db, world))).toBe(false)
  })

  it('is offered once the case is with the legislative body', async () => {
    expect(await offered(await transmittedCase(handle.db, world))).toBe(true)
  })
})
