import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parcels } from '@/db/schema'
import { setApplicantParcels } from '@/features/abutters/applicantParcels'
import { answersFor } from '@/features/determinations/answers'
import {
  type RecordDeterminationInput,
  recordDetermination,
} from '@/features/determinations/record'
import { importScenario } from '@/test/abutterWorld'
import { type BoardWorld, setupBoardWorld, submitBoardApplication } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { err } from '@/types/result'

const signal = new AbortController().signal
const NOW = new Date('2027-03-24T16:00:00Z')
let handle: TestDb
let world: BoardWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db)
})
afterEach(async () => {
  await handle.drop()
})

const REASON = 'The building site is across the ridge, 700 feet from the brook'

const des = (applicationId: string, answer: string, reason = ''): RecordDeterminationInput => ({
  applicationId,
  key: 'nh.des_proximity',
  answer,
  reason,
  supplierKey: null,
})

async function applicationOn(parcelId: string, db = handle.db, staffWorld = world) {
  const applicationId = await submitBoardApplication(
    db,
    staffWorld,
    staffWorld.pbTypeKey,
    '2027-03-24',
  )
  const set = await setApplicantParcels(
    db,
    staffWorld.staff,
    { applicationId, parcelIds: [parcelId] },
    signal,
  )
  expect(set.ok).toBe(true)
  return applicationId
}

describe('recordDetermination against the map suggestion', () => {
  let ids: Record<string, string>

  beforeEach(async () => {
    ids = await importScenario(handle.db, world.staff)
  })

  it('not_within against a within suggestion needs a reason', async () => {
    const id = await applicationOn(ids.M4 ?? '')
    expect(
      await recordDetermination(
        handle.db,
        world.staff,
        des(id, 'not_within', 'short'),
        signal,
        NOW,
      ),
    ).toEqual(err('reason_required'))
    expect(
      (
        await recordDetermination(
          handle.db,
          world.staff,
          des(id, 'not_within', REASON),
          signal,
          NOW,
        )
      ).ok,
    ).toBe(true)
  })

  it('not_within against a not within suggestion needs no reason', async () => {
    const id = await applicationOn(ids.M6 ?? '')
    expect(
      (await recordDetermination(handle.db, world.staff, des(id, 'not_within'), signal, NOW)).ok,
    ).toBe(true)
  })

  it('within_500ft needs no reason and stores the suggestion', async () => {
    const id = await applicationOn(ids.M4 ?? '')
    const result = await recordDetermination(
      handle.db,
      world.staff,
      des(id, 'within_500ft'),
      signal,
      NOW,
    )
    expect(result.ok).toBe(true)
    const [row] = await answersFor(handle.db, id)
    expect(row).toMatchObject({
      determinationKey: 'nh.des_proximity',
      answer: 'within_500ft',
      determinedOn: '2027-03-24',
    })
    expect(row?.suggested).toMatchObject({ state: 'known' })
  })

  it('not_applicable always needs a reason', async () => {
    const id = await applicationOn(ids.M6 ?? '')
    expect(
      await recordDetermination(handle.db, world.staff, des(id, 'not_applicable'), signal, NOW),
    ).toEqual(err('reason_required'))
  })

  it('an unmapped applicant parcel suggests unknown, so not_within needs a reason', async () => {
    const id = await applicationOn(ids.M4 ?? '')
    await handle.db
      .update(parcels)
      .set({ geom: null })
      .where(eq(parcels.id, ids.M4 ?? ''))
    expect(
      await recordDetermination(handle.db, world.staff, des(id, 'not_within'), signal, NOW),
    ).toEqual(err('reason_required'))
  })

  it('a reviewer cannot record the determination', async () => {
    const id = await applicationOn(ids.M4 ?? '')
    expect(
      await recordDetermination(handle.db, world.reviewer, des(id, 'within_500ft'), signal, NOW),
    ).toEqual(err('forbidden'))
  })
})

describe('recordDetermination without a water layer', () => {
  it('an unknown suggestion makes not_within need a reason', async () => {
    const ids = await importScenario(handle.db, world.staff, { water: 'none' })
    const id = await applicationOn(ids.M6 ?? '')
    expect(
      await recordDetermination(handle.db, world.staff, des(id, 'not_within'), signal, NOW),
    ).toEqual(err('reason_required'))
  })
})
