import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { officeClosures } from '@/db/schema'
import { availability } from '@/features/inspections/availability'
import { scheduleInspection } from '@/features/inspections/schedule'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  civil,
  INSPECTION_NOW,
  type InspectionWorld,
  insertInspection,
  setupInspectionWorld,
} from '@/test/inspectionFixtures'
import { staffActor } from '@/test/parcels'
import { err } from '@/types/result'

const signal = new AbortController().signal
let handle: TestDb
let w: InspectionWorld
let inspector: Awaited<ReturnType<typeof staffActor>>

beforeAll(async () => {
  handle = await makeTestDb()
  w = await setupInspectionWorld(handle.db)
  inspector = await staffActor(handle.db, 'inspector')
})
beforeEach(async () => {
  await handle.db.delete(officeClosures)
})
afterAll(async () => {
  await handle.drop()
})

async function closureRow(row: { closedOn: string; removedOn: string | null }): Promise<void> {
  await handle.db.insert(officeClosures).values({
    kind: 'one_off',
    closedOn: row.closedOn,
    reason: 'Storm',
    addedOn: '2027-06-01',
    addedBy: inspector.userId,
    removedOn: row.removedOn,
    removedBy: row.removedOn === null ? null : inspector.userId,
  })
}

describe('town closures block inspection slots', () => {
  it('a one-off closure removes its day from availability', async () => {
    await closureRow({ closedOn: '2027-07-07', removedOn: null })
    const dates = (
      await availability(
        handle.db,
        { from: civil('2027-07-05'), to: civil('2027-07-09') },
        civil('2027-07-01'),
        signal,
      )
    ).map((x) => x.date)
    expect(dates).not.toContain('2027-07-07')
    expect(dates).toContain('2027-07-09')
  })

  it('an on-grid booking on a closed day is refused as date_unavailable', async () => {
    await closureRow({ closedOn: '2027-07-07', removedOn: null })
    const id = await insertInspection(handle.db, w.trade.applicationId, 'rough', {
      channel: 'phone',
    })
    const result = await scheduleInspection(
      handle.db,
      w.world.staff,
      {
        inspectionId: id,
        inspectorUserId: inspector.userId,
        date: civil('2027-07-07'),
        startMinute: 570,
        expectedRowVersion: 1,
      },
      signal,
      { now: INSPECTION_NOW },
    )
    expect(result).toEqual(err('date_unavailable'))
  })
})
