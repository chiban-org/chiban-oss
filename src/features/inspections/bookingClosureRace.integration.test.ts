import { KY_PACK } from '@packs/ky'
import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { inspections, officeClosures } from '@/db/schema'
import { publishConfig } from '@/features/config/publish'
import { saveDraft } from '@/features/config/store'
import { scheduleInspection } from '@/features/inspections/schedule'
import { addOneOffClosure } from '@/features/officeClosures/changeClosures'
import { setHolidayBookingClosed } from '@/features/officeClosures/townLegalHolidays'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  civil,
  type InspectionWorld,
  insertInspection,
  setupInspectionWorld,
} from '@/test/inspectionFixtures'
import { blockedOrSettled } from '@/test/lockWait'
import { staffActor } from '@/test/parcels'
import { pausedAfterFirstRead } from '@/test/pausedRead'

const signal = new AbortController().signal
const NOW = new Date('2027-01-04T12:00:00Z')
const LEE_DAY = civil('2027-01-19')
const LEE_KEY = 'ky.holiday.robert_e_lee_day'
let handle: TestDb
let w: InspectionWorld

beforeAll(async () => {
  handle = await makeTestDb()
  w = await setupInspectionWorld(handle.db)
  const saved = await saveDraft(
    handle.db,
    w.world.admin,
    {
      kind: 'inspection_settings',
      key: 'default',
      body: {
        ...KY_PACK.inspectionSettingsDefault,
        schedulingDays: [2],
        minNoticeDays: 0,
        horizonDays: 90,
      },
    },
    signal,
  )
  if (!saved.ok) throw new Error(JSON.stringify(saved.error))
  await publishConfig(handle.db, w.world.admin, saved.value.versionId, signal)
})
beforeEach(async () => {
  await handle.db.delete(officeClosures)
  setActivePackForTest(KY_PACK)
})
afterEach(() => {
  setActivePackForTest(null)
})
afterAll(async () => {
  await handle.drop()
})

async function bookWhile(closing: () => Promise<unknown>) {
  const id = await insertInspection(handle.db, w.trade.applicationId, 'rough', { channel: 'phone' })
  const [row] = await handle.db.select().from(inspections).where(eq(inspections.id, id))
  const inspector = await staffActor(handle.db, 'inspector')
  const rival: { running: Promise<unknown>; waited: string } = {
    running: Promise.resolve(),
    waited: '',
  }
  const booked = await scheduleInspection(
    pausedAfterFirstRead(handle.db, officeClosures, async () => {
      rival.running = closing()
      rival.waited = await blockedOrSettled(handle.db, rival.running)
    }),
    w.world.staff,
    {
      inspectionId: id,
      inspectorUserId: inspector.userId,
      date: LEE_DAY,
      startMinute: 570,
      expectedRowVersion: row?.rowVersion ?? 0,
    },
    signal,
    { now: NOW },
  )
  return { booked, rival: await rival.running, waited: rival.waited }
}

describe('a booking racing a calendar change', () => {
  it('holds a holiday booking closure until the booking that read the day as open commits', async () => {
    const raced = await bookWhile(() =>
      setHolidayBookingClosed(
        handle.db,
        w.world.admin,
        { holidayKey: LEE_KEY, closed: true },
        signal,
        NOW,
      ),
    )
    expect(raced.waited).toBe('blocked')
    expect(raced.booked.ok).toBe(true)
    expect(raced.rival).toEqual({ ok: true, value: { movedClocks: 0, movedDeadlines: 0 } })
  })

  it('holds a one-off closure the same way', async () => {
    const raced = await bookWhile(() =>
      addOneOffClosure(
        handle.db,
        w.world.admin,
        { closedOn: LEE_DAY, reason: 'Water main' },
        signal,
        NOW,
      ),
    )
    expect(raced.waited).toBe('blocked')
    expect(raced.booked.ok).toBe(true)
  })
})
