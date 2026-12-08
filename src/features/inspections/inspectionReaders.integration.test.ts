import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { calendarPushes, inspections } from '@/db/schema'
import { inspectionsFor } from '@/features/contractors/dashboardInspections'
import { getDayList } from '@/features/inspections/dayList'
import { typeTaken } from '@/features/inspections/eligibility'
import { listInspectionHistory } from '@/features/inspections/history'
import { listMissingResults } from '@/features/inspections/inspectorWork'
import { reinspectableFailureIds } from '@/features/inspections/lookup'
import { listOwedResults } from '@/features/inspections/owedResults'
import { cancelInspection } from '@/features/inspections/schedule'
import { moveCase } from '@/features/lifecycle/kinds/moveCase'
import { setActivePackForTest } from '@/features/packs/registry'
import { portalInspectionLabel } from '@/features/portal/inspectionLabel'
import { setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { publishParityType } from '@/test/applicationParity'
import { withState } from '@/test/caseStates'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  bareInspection,
  civil,
  type InspectionWorld,
  insertInspection,
  newIssuedPermit,
  setupInspectionWorld,
} from '@/test/inspectionFixtures'
import { XX_BOOKED_INSPECTION } from '@/test/packs/xx/bookedInspection'
import { issuedPermit } from '@/test/suspensionStory'

const signal = new AbortController().signal
const DAY = civil('2027-07-07')
const NEXT_DAY = civil('2027-07-08')

describe('inspection readers at every lifecycle state', () => {
  let handle: TestDb
  let w: InspectionWorld
  let applicationId = ''
  const ids: Record<string, string> = {}

  beforeAll(async () => {
    handle = await makeTestDb()
    w = await setupInspectionWorld(handle.db)
    applicationId = (await newIssuedPermit(handle.db, w, 'EL')).applicationId
    const booked = (start: number) => ({
      inspectorUserId: w.inspector.userId,
      scheduledDate: DAY,
      startMinute: start,
      durationMinutes: 60,
    })
    ids.requested = await insertInspection(handle.db, applicationId, 'rough')
    ids.scheduled = await insertInspection(handle.db, applicationId, 'rough', {
      ...withState('inspection', 'scheduled'),
      ...booked(540),
    })
    ids.passed = await insertInspection(handle.db, applicationId, 'final', {
      ...withState('inspection', 'passed'),
      ...booked(600),
    })
    ids.failed = await insertInspection(handle.db, applicationId, 'rough', {
      ...withState('inspection', 'failed'),
      ...booked(660),
    })
    ids.cancelled = await insertInspection(handle.db, applicationId, 'rough', {
      ...withState('inspection', 'cancelled'),
      ...booked(720),
    })
  })
  afterAll(async () => {
    setActivePackForTest(null)
    await handle.drop()
  })

  const mine = (found: Iterable<string>) => {
    const all = new Set(found)
    return Object.entries(ids)
      .filter(([, id]) => all.has(id))
      .map(([name]) => name)
  }

  it('lists the booked, passed and failed stops on the inspector day', async () => {
    const day = await getDayList(
      handle.db,
      w.inspector,
      { inspectorUserId: w.inspector.userId, date: DAY },
      signal,
    )
    expect(mine(day.ok ? day.value.map((r) => r.inspectionId) : [])).toEqual([
      'scheduled',
      'passed',
      'failed',
    ])
  })

  it('owes a result only for the scheduled one', async () => {
    const missing = await listMissingResults(
      handle.db,
      w.inspector,
      { inspectorUserId: w.inspector.userId, today: NEXT_DAY, limit: 50 },
      signal,
    )
    expect(mine(missing.ok ? missing.value.rows.map((r) => r.inspectionId) : [])).toEqual([
      'scheduled',
    ])
    const owed = await listOwedResults(handle.db, w.official, NEXT_DAY, signal)
    expect(mine(owed.ok ? owed.value.map((r) => r.inspectionId) : [])).toEqual(['scheduled'])
  })

  it('labels each one on the portal', async () => {
    const rows = await listInspectionHistory(handle.db, w.official, applicationId, signal)
    const labels = new Map(rows.map((row) => [row.id, portalInspectionLabel(row, NEXT_DAY)]))
    expect(
      Object.fromEntries(Object.entries(ids).map(([name, id]) => [name, labels.get(id)])),
    ).toEqual({
      requested: { chip: 'neutral', label: 'Requested' },
      scheduled: { chip: 'neutral', label: 'Result pending' },
      passed: { chip: 'passed', label: 'Passed' },
      failed: { chip: 'failed', label: 'Failed' },
      cancelled: { chip: 'neutral', label: 'Cancelled' },
    })
  })

  it('shows the contractor only the upcoming booked one', async () => {
    const summary = (await inspectionsFor(handle.db, [applicationId], civil('2027-07-06'))).get(
      applicationId,
    )
    expect(summary?.upcoming.length).toBe(1)
    expect(summary?.resultsOwed).toEqual([])
  })

  it('takes a passed type, and lets only the failed one be reinspected', async () => {
    expect(await typeTaken(handle.db, applicationId, 'final')).toBe('inspection_already_passed')
    expect(await typeTaken(handle.db, applicationId, 'rough')).toBe('inspection_already_open')
    expect(mine(await reinspectableFailureIds(handle.db, applicationId))).toEqual(['failed'])
  })
})

describe('a booked inspection under a lifecycle whose scheduled state is called booked', () => {
  let handle: TestDb

  beforeAll(async () => {
    handle = await makeTestDb()
  })
  afterAll(async () => {
    setActivePackForTest(null)
    await handle.drop()
  })

  it('pushes a calendar cancel when it is cancelled', async () => {
    const world = await setupAppLifecycleWorld(handle.db, XX_BOOKED_INSPECTION)
    await publishParityType(handle.db, world)
    const permitId = await issuedPermit(handle.db, world)
    const id = await bareInspection(handle.db, permitId, {
      inspectorUserId: world.staff.userId,
      scheduledDate: '2027-05-04',
      startMinute: 540,
      durationMinutes: 60,
    })
    const now = new Date('2027-05-04T15:00:00Z')
    await handle.db.transaction((tx) =>
      moveCase(tx, world.staff, { case: { kind: 'inspection', id }, purpose: 'book' }, signal, now),
    )
    const [row] = await handle.db.select().from(inspections).where(eq(inspections.id, id))
    const cancelled = await cancelInspection(
      handle.db,
      world.staff,
      { inspectionId: id, reason: 'staff', expectedRowVersion: row?.rowVersion ?? 0 },
      signal,
      { now },
    )
    expect(cancelled).toMatchObject({ ok: true })
    const pushes = await handle.db
      .select({ op: calendarPushes.op })
      .from(calendarPushes)
      .where(eq(calendarPushes.inspectionId, id))
    expect(pushes.map((p) => p.op)).toEqual(['cancel'])
  })
})
