import { inArray } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parcels } from '@/db/schema'
import { setApplicantParcels } from '@/features/abutters/applicantParcels'
import { suggestProximity } from '@/features/boards/proximitySuggestion'
import { importScenario } from '@/test/abutterWorld'
import { type BoardWorld, setupBoardWorld, submitBoardApplication } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'

const signal = new AbortController().signal
const NOW = new Date('2027-03-24T16:00:00Z')
let handle: TestDb
let world: BoardWorld
let ids: Record<string, string>

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db)
})
afterEach(async () => {
  await handle.drop()
})

async function applicationOn(parcel: string) {
  const applicationId = await submitBoardApplication(
    handle.db,
    world,
    world.pbTypeKey,
    '2027-03-24',
  )
  const set = await setApplicantParcels(
    handle.db,
    world.staff,
    { applicationId, parcelIds: [ids[parcel] ?? ''] },
    signal,
  )
  expect(set.ok).toBe(true)
  return applicationId
}

describe('suggestProximity', () => {
  beforeEach(async () => {
    ids = await importScenario(handle.db, world.staff)
  })

  it('parcel 400 ft from Mink Brook suggests within 500 ft', async () => {
    const id = await applicationOn('M4')
    const suggestion = await suggestProximity(handle.db, id, NOW, signal)
    expect(suggestion.state).toBe('known')
    if (suggestion.state === 'known') {
      expect(suggestion.value.within).toBe(true)
      expect(suggestion.value.withinFt).toBeCloseTo(400, 0)
    }
  })

  it('parcel 650 ft away suggests not within', async () => {
    const id = await applicationOn('M6')
    const suggestion = await suggestProximity(handle.db, id, NOW, signal)
    expect(suggestion.state).toBe('known')
    if (suggestion.state === 'known') {
      expect(suggestion.value.within).toBe(false)
      expect(suggestion.value.withinFt).toBeCloseTo(650, 0)
    }
  })

  it('the nearer of two applicant parcels decides', async () => {
    const id = await applicationOn('M6')
    await setApplicantParcels(
      handle.db,
      world.staff,
      { applicationId: id, parcelIds: [ids.M6 ?? '', ids.M4 ?? ''] },
      signal,
    )
    const suggestion = await suggestProximity(handle.db, id, NOW, signal)
    expect(suggestion.state === 'known' && suggestion.value.within).toBe(true)
  })
})

describe('an applicant parcel without geometry', () => {
  beforeEach(async () => {
    ids = await importScenario(handle.db, world.staff)
  })

  async function unmap(...names: string[]) {
    await handle.db
      .update(parcels)
      .set({ geom: null })
      .where(
        inArray(
          parcels.id,
          names.map((n) => ids[n] ?? ''),
        ),
      )
  }

  it('an unmapped applicant parcel suggests unknown', async () => {
    const id = await applicationOn('M4')
    await unmap('M4')
    expect(await suggestProximity(handle.db, id, NOW, signal)).toEqual({ state: 'unknown' })
  })

  it('a far mapped parcel beside an unmapped one suggests unknown', async () => {
    const id = await applicationOn('M6')
    await setApplicantParcels(
      handle.db,
      world.staff,
      { applicationId: id, parcelIds: [ids.M6 ?? '', ids.M4 ?? ''] },
      signal,
    )
    await unmap('M4')
    expect(await suggestProximity(handle.db, id, NOW, signal)).toEqual({ state: 'unknown' })
  })
})

describe('without a water layer', () => {
  it('no water layer suggests unknown', async () => {
    ids = await importScenario(handle.db, world.staff, { water: 'none' })
    const id = await applicationOn('M4')
    expect(await suggestProximity(handle.db, id, NOW, signal)).toEqual({ state: 'unknown' })
  })
})
