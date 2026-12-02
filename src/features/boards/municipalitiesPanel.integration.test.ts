import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setApplicationMunicipalities } from '@/features/boards/applicationMunicipalities'
import { loadMunicipalitiesPanel } from '@/features/boards/municipalitiesPanel'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { publishRegionalContacts, submitBoardApplication } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { XX_MA_CLASSIFICATION_KEY, XX_MA_TYPE_KEY } from '@/test/packs/xx/mapAmendmentRules'

const signal = new AbortController().signal
let handle: TestDb
let world: MapAmendmentWorld
let applicationId: string

function withNeighbourRole(pack: StatePack): StatePack {
  return {
    ...pack,
    manifest: {
      ...pack.manifest,
      classifications: pack.manifest.classifications.map((c) =>
        c.key !== XX_MA_CLASSIFICATION_KEY || c.abutters === null
          ? c
          : {
              ...c,
              abutters: {
                ...c.abutters,
                conditionalRoles: [
                  { role: 'municipal_reviewing_authority', when: 'xx.wetland_buffer' },
                ],
              },
            },
      ),
    },
  }
}

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(XX_MAP_AMENDMENT)
  world = await setupMapAmendmentWorld(handle.db)
  await publishRegionalContacts(handle.db, world)
  applicationId = await submitBoardApplication(handle.db, world, XX_MA_TYPE_KEY, '2027-01-04')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the standalone municipalities panel', () => {
  it('is not shown when no notice names a neighbouring reviewing authority', async () => {
    expect(await loadMunicipalitiesPanel(handle.db, world.staff, applicationId, signal)).toBeNull()
  })

  it('lets staff record the abutting municipalities when a notice names their reviewing authority', async () => {
    setActivePackForTest(withNeighbourRole(XX_MAP_AMENDMENT))
    const empty = await loadMunicipalitiesPanel(handle.db, world.staff, applicationId, signal)
    expect(empty).toMatchObject({
      applicationId,
      canManage: true,
      municipalities: { abutting: [], included: [] },
    })
    expect(empty?.municipalities.options.length).toBeGreaterThan(0)
    const key = empty?.municipalities.options[0]?.key ?? ''
    const set = await setApplicationMunicipalities(
      handle.db,
      world.staff,
      { applicationId, municipalities: [{ key, relation: 'abutting' }] },
      signal,
    )
    expect(set.ok).toBe(true)
    const recorded = await loadMunicipalitiesPanel(handle.db, world.staff, applicationId, signal)
    expect(recorded?.municipalities.abutting).toEqual([key])
  })
})
