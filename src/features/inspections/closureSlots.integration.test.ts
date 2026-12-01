import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { inspections, officeClosures } from '@/db/schema'
import { availability } from '@/features/inspections/availability'
import { loadScheduleBoard } from '@/features/inspections/boardData'
import { loadPortalInspections } from '@/features/inspections/portalInspections'
import { requestInspection } from '@/features/inspections/requestInspection'
import { scheduleInspection } from '@/features/inspections/schedule'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  checklistIdFor,
  civil,
  INSPECTION_NOW,
  type InspectionWorld,
  insertInspection,
  newIssuedPermit,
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

  async function book(date: string): ReturnType<typeof scheduleInspection> {
    const id = await insertInspection(handle.db, w.trade.applicationId, 'rough', {
      channel: 'phone',
    })
    return await scheduleInspection(
      handle.db,
      w.world.staff,
      {
        inspectionId: id,
        inspectorUserId: inspector.userId,
        date: civil(date),
        startMinute: 570,
        expectedRowVersion: 1,
      },
      signal,
      { now: INSPECTION_NOW },
    )
  }

  it('an on-grid booking on a closed day is refused as date_unavailable', async () => {
    await closureRow({ closedOn: '2027-07-07', removedOn: null })
    expect(await book('2027-07-07')).toEqual(err('date_unavailable'))
  })

  it('an on-grid booking on the open day 2027-07-09 succeeds', async () => {
    await closureRow({ closedOn: '2027-07-07', removedOn: null })
    expect((await book('2027-07-09')).ok).toBe(true)
  })

  it('a booking on a day closed later stays unchanged', async () => {
    const booked = await book('2027-07-07')
    expect(booked.ok).toBe(true)
    const rows = () =>
      handle.db.select().from(inspections).where(eq(inspections.scheduledDate, '2027-07-07'))
    const before = await rows()
    await closureRow({ closedOn: '2027-07-07', removedOn: null })
    expect(await rows()).toEqual(before)
    expect(before.length).toBeGreaterThan(0)
  })

  it('the schedule board offers no open date on the closed day', async () => {
    await closureRow({ closedOn: '2027-07-07', removedOn: null })
    const board = await loadScheduleBoard(handle.db, w.world.staff, signal, {
      now: INSPECTION_NOW,
    })
    if (!board.ok) throw new Error('forbidden')
    expect(board.value.openDates).not.toContain('2027-07-07')
    expect(board.value.openDates).toContain('2027-07-09')
    expect(board.value.days.map((d) => d.date)).not.toContain('2027-07-07')
  })

  it('the portal offers no date on the closed day', async () => {
    await closureRow({ closedOn: '2027-07-07', removedOn: null })
    const permit = await newIssuedPermit(handle.db, w, 'EL')
    const view = await loadPortalInspections(
      handle.db,
      w.world.applicant,
      permit.applicationId,
      signal,
      INSPECTION_NOW,
    )
    if (!view.ok) throw new Error('not_found')
    expect(view.value.dates).not.toContain('2027-07-07')
    expect(view.value.dates).toContain('2027-07-09')
  })

  it('a request preferring the closed day is refused as preferred_date_unavailable', async () => {
    await closureRow({ closedOn: '2027-07-07', removedOn: null })
    const permit = await newIssuedPermit(handle.db, w, 'EL')
    const result = await requestInspection(
      handle.db,
      w.world.staff,
      {
        applicationId: permit.applicationId,
        checklistVersionId: await checklistIdFor(handle.db, permit.applicationId, 'rough'),
        channel: 'phone',
        contactName: 'Pat Contact',
        preferredDate: civil('2027-07-07'),
      },
      signal,
      { now: INSPECTION_NOW },
    )
    expect(result).toEqual(err('preferred_date_unavailable'))
  })
})
