import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { inspections } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { requestInspection } from '@/features/inspections/requestInspection'
import { cancelInspection } from '@/features/inspections/schedule'
import { moveCase } from '@/features/lifecycle/kinds/moveCase'
import { setActivePackForTest } from '@/features/packs/registry'
import { setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { publishParityType } from '@/test/applicationParity'
import { closureLockFirst } from '@/test/caseLockRace'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  bareInspection,
  checklistIdFor,
  INSPECTION_NOW,
  type InspectionWorld,
  newIssuedPermit,
  setupInspectionWorld,
} from '@/test/inspectionFixtures'
import { XX_BOOKED_INSPECTION } from '@/test/packs/xx/bookedInspection'
import { issuedPermit } from '@/test/suspensionStory'

const signal = new AbortController().signal

interface Slot {
  inspector: Actor
  date: string
  startMinute: number
  now: Date
}

async function inspectionRow(db: Db, id: string) {
  const [r] = await db.select().from(inspections).where(eq(inspections.id, id))
  if (r === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'missing inspection')
  return r
}

async function book(db: Db, actor: Actor, id: string, slot: Slot) {
  await db
    .update(inspections)
    .set({
      inspectorUserId: slot.inspector.userId,
      scheduledDate: slot.date,
      startMinute: slot.startMinute,
      durationMinutes: 60,
    })
    .where(eq(inspections.id, id))
  return await db.transaction((tx) =>
    moveCase(tx, actor, { case: { kind: 'inspection', id }, purpose: 'book' }, signal, slot.now),
  )
}

async function violatedConstraint(attempt: Promise<unknown>): Promise<string | null> {
  try {
    await attempt
    return null
  } catch (e) {
    return (e as { cause?: { constraint?: string } }).cause?.constraint ?? null
  }
}

describe('a slot booked under a lifecycle whose scheduled state is called booked', () => {
  let handle: TestDb

  beforeAll(async () => {
    handle = await makeTestDb()
  })
  afterAll(async () => {
    setActivePackForTest(null)
    await handle.drop()
  })

  it('refuses a second booking of one slot when the scheduled state has another name', async () => {
    const world = await setupAppLifecycleWorld(handle.db, XX_BOOKED_INSPECTION)
    await publishParityType(handle.db, world)
    const permitId = await issuedPermit(handle.db, world)
    const inspectionA = await bareInspection(handle.db, permitId)
    const inspectionB = await bareInspection(handle.db, permitId)
    const now = new Date('2027-05-04T15:00:00Z')
    const slot = { inspector: world.staff, date: '2027-05-04', startMinute: 540, now }
    expect(await book(handle.db, world.staff, inspectionA, slot)).toMatchObject({ ok: true })
    expect(await inspectionRow(handle.db, inspectionA)).toMatchObject({
      state: 'booked',
      bookingStatus: 'held',
    })
    expect(await violatedConstraint(book(handle.db, world.staff, inspectionB, slot))).toBe(
      'inspections_slot_idx',
    )
  })
})

describe('the booking column of an NH inspection', () => {
  let handle: TestDb
  let w: InspectionWorld

  beforeAll(async () => {
    handle = await makeTestDb()
    w = await setupInspectionWorld(handle.db)
  })
  afterAll(async () => {
    setActivePackForTest(null)
    await handle.drop()
  })

  async function requestInput(applicationId: string) {
    return {
      applicationId,
      checklistVersionId: await checklistIdFor(handle.db, applicationId, 'rough'),
      channel: 'phone' as const,
      contactName: 'Pat Contact',
    }
  }

  it('derives the booking from the category on every move', async () => {
    const permit = await newIssuedPermit(handle.db, w, 'EL')
    const made = await requestInspection(
      handle.db,
      w.official,
      await requestInput(permit.applicationId),
      signal,
      { now: INSPECTION_NOW },
    )
    if (!made.ok) throw new AppError(ErrorIds.DB_INVARIANT, made.error)
    const i = made.value.inspectionId
    expect(await inspectionRow(handle.db, i)).toMatchObject({
      state: 'requested',
      bookingStatus: 'pending',
    })
    const slot = {
      inspector: w.inspector,
      date: '2027-07-07',
      startMinute: 540,
      now: INSPECTION_NOW,
    }
    expect(await book(handle.db, w.official, i, slot)).toMatchObject({ ok: true })
    expect(await inspectionRow(handle.db, i)).toMatchObject({
      state: 'scheduled',
      bookingStatus: 'held',
    })
    const cancelled = await handle.db.transaction((tx) =>
      moveCase(
        tx,
        w.official,
        { case: { kind: 'inspection', id: i }, purpose: 'cancel', outcome: 'staff' },
        signal,
        INSPECTION_NOW,
      ),
    )
    expect(cancelled).toMatchObject({ ok: true })
    expect(await inspectionRow(handle.db, i)).toMatchObject({
      state: 'cancelled',
      bookingStatus: 'none',
      cancelReason: 'staff',
    })
  })

  it('waits for an office closure edit before it requests an inspection', async () => {
    const permit = await newIssuedPermit(handle.db, w, 'EL')
    const input = await requestInput(permit.applicationId)
    const { waited, free, result } = await closureLockFirst(
      handle.db,
      { kind: 'application', id: permit.applicationId },
      () => requestInspection(handle.db, w.official, input, signal, { now: INSPECTION_NOW }),
    )
    expect(result).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })
  it('waits for an office closure edit before it cancels an inspection', async () => {
    const permit = await newIssuedPermit(handle.db, w, 'EL')
    const made = await requestInspection(
      handle.db,
      w.official,
      await requestInput(permit.applicationId),
      signal,
      { now: INSPECTION_NOW },
    )
    if (!made.ok) throw new AppError(ErrorIds.DB_INVARIANT, made.error)
    const { waited, free, result } = await closureLockFirst(
      handle.db,
      { kind: 'application', id: permit.applicationId },
      () =>
        cancelInspection(
          handle.db,
          w.official,
          { inspectionId: made.value.inspectionId, reason: 'staff', expectedRowVersion: 1 },
          signal,
          { now: INSPECTION_NOW },
        ),
    )
    expect(result).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })
})
