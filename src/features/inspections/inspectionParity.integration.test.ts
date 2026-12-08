import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { auditLog, inspections, notificationOutbox } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { recordInspectionResult } from '@/features/inspections/recordResult'
import { requestInspection } from '@/features/inspections/requestInspection'
import { cancelInspection, scheduleInspection } from '@/features/inspections/schedule'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { applicationMover, SYSTEM_ACTOR } from '@/test/applicationMoveWorld'
import { publishParityType } from '@/test/applicationParity'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  checklistIdFor,
  civil,
  INSPECTION_NOW,
  type InspectionWorld,
  newIssuedPermit,
  passingItems,
  RESULT_NOW,
  setupInspectionWorld,
  slotInspection,
} from '@/test/inspectionFixtures'
import { suspendByMove } from '@/test/moveByTarget'
import { issuedPermit } from '@/test/suspensionStory'

const signal = new AbortController().signal
const BOOK_DAY = civil('2027-07-07')

async function rowOf(db: TestDb['db'], id: string) {
  const [r] = await db.select().from(inspections).where(eq(inspections.id, id))
  if (r === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'missing inspection')
  return r
}

async function auditActions(db: TestDb['db'], id: string): Promise<string[]> {
  const rows = await db
    .select({ action: auditLog.action })
    .from(auditLog)
    .where(eq(auditLog.entityId, id))
  return rows.map((r) => r.action)
}

describe('inspection writers on an NH permit', () => {
  let handle: TestDb
  let w: InspectionWorld
  let slot = 300

  beforeAll(async () => {
    handle = await makeTestDb()
    w = await setupInspectionWorld(handle.db)
  })
  afterAll(async () => {
    setActivePackForTest(null)
    await handle.drop()
  })

  async function request(applicationId: string, reinspectionOf?: string) {
    return await requestInspection(
      handle.db,
      w.official,
      {
        applicationId,
        checklistVersionId: await checklistIdFor(handle.db, applicationId, 'rough'),
        channel: 'phone',
        contactName: 'Pat Contact',
        ...(reinspectionOf === undefined ? {} : { reinspectionOf }),
      },
      signal,
      { now: INSPECTION_NOW },
    )
  }

  async function requested(applicationId: string): Promise<string> {
    const made = await request(applicationId)
    if (!made.ok) throw new AppError(ErrorIds.DB_INVARIANT, `request refused: ${made.error}`)
    return made.value.inspectionId
  }

  async function book(id: string) {
    slot += 61
    return await scheduleInspection(
      handle.db,
      w.official,
      {
        inspectionId: id,
        inspectorUserId: w.inspector.userId,
        date: BOOK_DAY,
        startMinute: slot,
        expectedRowVersion: (await rowOf(handle.db, id)).rowVersion,
        offGrid: { reason: 'Booked off the grid for the parity story.' },
      },
      signal,
      { now: INSPECTION_NOW },
    )
  }

  async function cancel(id: string, actor: Actor = w.official) {
    return await cancelInspection(
      handle.db,
      actor,
      {
        inspectionId: id,
        reason: 'staff',
        expectedRowVersion: (await rowOf(handle.db, id)).rowVersion,
      },
      signal,
      { now: INSPECTION_NOW },
    )
  }

  async function result(id: string, outcome: 'passed' | 'failed') {
    const { applicationId } = await rowOf(handle.db, id)
    const passing = await passingItems(handle.db, applicationId, 'rough')
    return await recordInspectionResult(
      handle.db,
      w.inspector,
      {
        inspectionId: id,
        expectedRowVersion: (await rowOf(handle.db, id)).rowVersion,
        result: outcome,
        items:
          outcome === 'passed'
            ? passing
            : passing.map((item, i) => (i === 0 ? { ...item, outcome: 'fail' as const } : item)),
        ...(outcome === 'failed' ? { notes: 'Footing depth short of the drawings.' } : {}),
      },
      signal,
      { now: RESULT_NOW },
    )
  }

  async function permitEvents(applicationId: string): Promise<string[]> {
    return (await caseEventsFor(handle.db, { kind: 'application', id: applicationId }))
      .map((e) => e.key)
      .filter((k) => k.startsWith('inspection_'))
  }

  it('requests an inspection as requested and pending', async () => {
    const permit = await newIssuedPermit(handle.db, w, 'EL')
    const id = await requested(permit.applicationId)
    expect(await rowOf(handle.db, id)).toMatchObject({
      status: 'requested',
      bookingStatus: 'pending',
      channel: 'phone',
    })
    expect(await auditActions(handle.db, id)).toContain('inspection.request')
  })

  it('books and rebooks it as scheduled and held', async () => {
    const permit = await newIssuedPermit(handle.db, w, 'EL')
    const id = await requested(permit.applicationId)
    expect(await book(id)).toMatchObject({ ok: true, value: { calendarSequence: 0 } })
    expect(await rowOf(handle.db, id)).toMatchObject({
      status: 'scheduled',
      bookingStatus: 'held',
      scheduledDate: BOOK_DAY,
    })
    expect(await book(id)).toMatchObject({ ok: true, value: { calendarSequence: 1 } })
    expect(await auditActions(handle.db, id)).toEqual(
      expect.arrayContaining(['inspection.schedule']),
    )
  })

  it('cancels it by staff and refuses a second cancellation', async () => {
    const permit = await newIssuedPermit(handle.db, w, 'EL')
    const id = await requested(permit.applicationId)
    await book(id)
    expect(await cancel(id)).toMatchObject({ ok: true })
    expect(await rowOf(handle.db, id)).toMatchObject({
      status: 'cancelled',
      bookingStatus: 'none',
      cancelReason: 'staff',
    })
    expect(await auditActions(handle.db, id)).toContain('inspection.cancel')
    expect(await cancel(id)).toEqual({ ok: false, error: 'not_cancellable' })
  })

  it('records a pass, emitting both events on the permit in order', async () => {
    const permit = await newIssuedPermit(handle.db, w, 'EL')
    const id = await requested(permit.applicationId)
    expect(await result(id, 'passed')).toEqual({ ok: false, error: 'not_scheduled' })
    await book(id)
    expect(await result(id, 'passed')).toMatchObject({ ok: true })
    expect(await rowOf(handle.db, id)).toMatchObject({ status: 'passed', bookingStatus: 'none' })
    expect(await permitEvents(permit.applicationId)).toEqual([
      'inspection_recorded',
      'inspection_passed',
    ])
    expect(await auditActions(handle.db, id)).toContain('inspection.result')
    expect(await request(permit.applicationId, id)).toEqual({
      ok: false,
      error: 'reinspection_not_failed',
    })
  })

  it('records a failure and allows one reinspection of it', async () => {
    const permit = await newIssuedPermit(handle.db, w, 'EL')
    const id = await requested(permit.applicationId)
    await book(id)
    expect(await result(id, 'failed')).toMatchObject({ ok: true })
    expect(await rowOf(handle.db, id)).toMatchObject({ status: 'failed', bookingStatus: 'none' })
    expect(await permitEvents(permit.applicationId)).toEqual(['inspection_recorded'])
    const again = await request(permit.applicationId, id)
    expect(again).toMatchObject({ ok: true })
    expect(await request(permit.applicationId, id)).toEqual({
      ok: false,
      error: 'reinspection_open',
    })
  })
})

describe('inspections on a permit that leaves issued standing', () => {
  let handle: TestDb
  let world: AppLifecycleWorld
  let slot = 700

  beforeAll(async () => {
    handle = await makeTestDb()
    world = await setupAppLifecycleWorld(handle.db)
    await publishParityType(handle.db, world)
  })
  afterAll(async () => {
    setActivePackForTest(null)
    await handle.drop()
  })

  async function bookedPermit(): Promise<{ permitId: string; inspectionId: string }> {
    const permitId = await issuedPermit(handle.db, world)
    slot += 1
    const inspectionId = await slotInspection(handle.db, permitId, world.staff.userId, {
      date: '2027-08-02',
      startMinute: slot,
    })
    return { permitId, inspectionId }
  }

  async function cancelledAs(permitId: string, inspectionId: string, reason: string) {
    expect(await rowOf(handle.db, inspectionId)).toMatchObject({
      status: 'cancelled',
      bookingStatus: 'none',
      cancelReason: reason,
    })
    expect(await auditActions(handle.db, inspectionId)).toContain('inspection.cancel')
    const queued = await handle.db
      .select({ payload: notificationOutbox.payload })
      .from(notificationOutbox)
      .where(
        and(
          eq(notificationOutbox.applicationId, permitId),
          eq(notificationOutbox.event, 'inspection_cancelled'),
        ),
      )
    expect(queued.map((q) => q.payload)).toContainEqual(
      expect.objectContaining({ discriminator: `${inspectionId}:cancelled` }),
    )
  }

  it('cancels a booked inspection when the permit is suspended', async () => {
    const { permitId, inspectionId } = await bookedPermit()
    await suspendByMove(handle.db, permitId, civil('2027-03-20'))
    await cancelledAs(permitId, inspectionId, 'permit_suspended')
  })

  it('cancels a booked inspection when the permit expires', async () => {
    const { permitId, inspectionId } = await bookedPermit()
    const moved = await applicationMover(handle.db, world).move(
      permitId,
      SYSTEM_ACTOR,
      { purpose: 'expire' },
      '2027-09-13',
    )
    expect(moved).toMatchObject({ ok: true })
    await cancelledAs(permitId, inspectionId, 'permit_expired')
  })

  it('cancels a booked inspection when the permit is closed', async () => {
    const { permitId, inspectionId } = await bookedPermit()
    const moved = await applicationMover(handle.db, world).move(
      permitId,
      world.staff,
      { purpose: 'close' },
      '2027-05-03',
    )
    expect(moved).toMatchObject({ ok: true })
    await cancelledAs(permitId, inspectionId, 'permit_closed')
  })
})
