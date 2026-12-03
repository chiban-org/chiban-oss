import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, parcels, projects } from '@/db/schema'
import { scheduleHearing } from '@/features/hearings/hearings'
import {
  letterPropertyLocation,
  noticePropertyLocation,
  recordPropertyLocation,
} from '@/features/notices/propertyLocation'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { completedMapAmendment, landBoardMeeting } from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'

const signal = new AbortController().signal
let handle: TestDb
let world: MapAmendmentWorld

async function siteAddressOf(applicationId: string): Promise<string> {
  const [row] = await handle.db
    .select({ address: parcels.siteAddress })
    .from(applications)
    .innerJoin(projects, eq(projects.id, applications.projectId))
    .innerJoin(parcels, eq(parcels.id, projects.parcelId))
    .where(eq(applications.id, applicationId))
  return row?.address ?? ''
}

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the property location of a map amendment notice', () => {
  it('refuses to schedule a hearing before the property location is recorded', async () => {
    const noLocation = await completedMapAmendment(handle.db, world, '2027-01-14', false)
    const scheduled = await scheduleHearing(
      handle.db,
      world.staff,
      {
        applicationId: noLocation,
        meetingId: await landBoardMeeting(handle.db, '2027-03-10'),
        kind: 'public_hearing',
      },
      signal,
    )
    expect(scheduled.ok ? null : scheduled.error).toBe('property_location_missing')
  })

  it('fills notice.propertyLocation with the address and the cross streets', async () => {
    const app = await completedMapAmendment(handle.db, world)
    expect(await siteAddressOf(app)).toBe('14 Orchard Lane')
    expect(await noticePropertyLocation(handle.db, app)).toBe(
      '14 Orchard Lane, between Mill Street and Ferry Road',
    )
  })

  it('falls back to the parcel site address when no location is recorded', async () => {
    const app = await completedMapAmendment(handle.db, world, '2027-01-14', false)
    expect(await letterPropertyLocation(handle.db, app)).toBe('14 Orchard Lane')
    expect(await noticePropertyLocation(handle.db, app)).toBe('')
  })

  it('uses the geographic description at an intersection', async () => {
    const app = await completedMapAmendment(handle.db, world)
    await recordPropertyLocation(
      handle.db,
      world.staff,
      {
        applicationId: app,
        geographicDescription: 'The north lot of Orchard Farm',
        crossStreets: 'Mill Street and Ferry Road',
        atIntersection: true,
      },
      signal,
    )
    expect(await noticePropertyLocation(handle.db, app)).toBe(
      'The north lot of Orchard Farm, at the intersection of Mill Street and Ferry Road',
    )
  })

  it('refuses a location without cross streets', async () => {
    const app = await completedMapAmendment(handle.db, world)
    const refused = await recordPropertyLocation(
      handle.db,
      world.staff,
      { applicationId: app, geographicDescription: null, crossStreets: ' ', atIntersection: false },
      signal,
    )
    expect(refused.ok ? null : refused.error).toBe('cross_streets_required')
  })

  it('refuses to schedule a hearing when the parcel has no site address and no description is recorded', async () => {
    const app = await completedMapAmendment(handle.db, world)
    const [project] = await handle.db
      .select({ parcelId: projects.parcelId })
      .from(applications)
      .innerJoin(projects, eq(projects.id, applications.projectId))
      .where(eq(applications.id, app))
    await handle.db
      .update(parcels)
      .set({ siteAddress: ' ' })
      .where(eq(parcels.id, project?.parcelId ?? ''))
    const scheduled = await scheduleHearing(
      handle.db,
      world.staff,
      {
        applicationId: app,
        meetingId: await landBoardMeeting(handle.db, '2027-03-10'),
        kind: 'public_hearing',
      },
      signal,
    )
    expect(scheduled.ok ? null : scheduled.error).toBe('property_location_missing')
  })
})
