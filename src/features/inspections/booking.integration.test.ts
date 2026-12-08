import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { inspections } from '@/db/schema'
import { recordInspectionResult } from '@/features/inspections/recordResult'
import { cancelInspection, scheduleInspection } from '@/features/inspections/schedule'
import { withState } from '@/test/caseStates'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  civil,
  INSPECTION_NOW,
  type InspectionWorld,
  insertInspection,
  newIssuedPermit,
  passingItems,
  RESULT_NOW,
  scheduledInspection,
  setupInspectionWorld,
} from '@/test/inspectionFixtures'
import { slotFreed } from '@/test/inspectionSlots'

const signal = new AbortController().signal
const DATE = civil('2027-07-07')
const START = 570
let handle: TestDb
let w: InspectionWorld

beforeAll(async () => {
  handle = await makeTestDb()
  w = await setupInspectionWorld(handle.db)
})
afterAll(async () => {
  await handle.drop()
})

async function row(id: string) {
  const [r] = await handle.db.select().from(inspections).where(eq(inspections.id, id))
  if (r === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'missing inspection')
  return r
}

async function holdSlot(): Promise<string> {
  const permit = await newIssuedPermit(handle.db, w, 'EL')
  return await scheduledInspection(handle.db, w.inspector, permit.applicationId, 'rough', {
    scheduledDate: DATE,
    startMinute: START,
  })
}

async function violatedConstraint(attempt: Promise<unknown>): Promise<string | null> {
  try {
    await attempt
    return null
  } catch (e) {
    return (e as { cause?: { constraint?: string } }).cause?.constraint ?? null
  }
}

async function indexPredicates(names: string[]): Promise<string[]> {
  const result = await handle.db.execute<{ indexname: string; predicate: string }>(sql`
    select c.relname as indexname, pg_get_expr(i.indpred, i.indrelid) as predicate
    from pg_index i join pg_class c on c.oid = i.indexrelid
    where c.relname in (${sql.join(
      names.map((n) => sql`${n}`),
      sql`, `,
    )})
  `)
  return names.map((n) => result.rows.find((r) => r.indexname === n)?.predicate ?? '')
}

describe('inspection booking column', () => {
  it('refuses a second booking of one inspector slot', async () => {
    await holdSlot()
    expect(await violatedConstraint(holdSlot())).toBe('inspections_slot_idx')
  })

  it('frees the slot once the inspection is cancelled', async () => {
    const permit = await newIssuedPermit(handle.db, w, 'EL')
    const first = await scheduledInspection(handle.db, w.inspector, permit.applicationId, 'rough', {
      scheduledDate: civil('2027-07-09'),
      startMinute: START,
    })
    const cancelled = await cancelInspection(
      handle.db,
      w.world.staff,
      { inspectionId: first, expectedRowVersion: (await row(first)).rowVersion, reason: 'staff' },
      signal,
    )
    expect(cancelled.ok).toBe(true)
    const second = await insertInspection(handle.db, permit.applicationId, 'rough')
    const booked = await scheduleInspection(
      handle.db,
      w.world.staff,
      {
        inspectionId: second,
        inspectorUserId: w.inspector.userId,
        date: civil('2027-07-09'),
        startMinute: START,
        expectedRowVersion: (await row(second)).rowVersion,
      },
      signal,
      { now: INSPECTION_NOW },
    )
    expect(booked).toMatchObject({ ok: true })
  })

  it('allows one open reinspection of a failed inspection', async () => {
    const permit = await newIssuedPermit(handle.db, w, 'EL')
    const failed = await insertInspection(handle.db, permit.applicationId, 'rough', {
      ...withState('inspection', 'failed'),
    })
    await insertInspection(handle.db, permit.applicationId, 'rough', { reinspectionOf: failed })
    expect(
      await violatedConstraint(
        insertInspection(handle.db, permit.applicationId, 'rough', { reinspectionOf: failed }),
      ),
    ).toBe('inspections_one_open_reinspection_idx')
  })

  it.each([
    'passed',
    'failed',
  ] as const)('frees the slot once a %s result is recorded', async (result) => {
    const permit = await newIssuedPermit(handle.db, w, 'EL')
    const day = civil('2027-07-07')
    const first = await scheduledInspection(handle.db, w.inspector, permit.applicationId, 'rough', {
      scheduledDate: day,
      startMinute: START + 60,
    })
    expect((await row(first)).bookingStatus).toBe('held')
    const passing = await passingItems(handle.db, permit.applicationId, 'rough')
    const items =
      result === 'passed'
        ? passing
        : passing.map((item, i) => (i === 0 ? { ...item, outcome: 'fail' as const } : item))
    const recorded = await recordInspectionResult(
      handle.db,
      w.inspector,
      {
        inspectionId: first,
        expectedRowVersion: (await row(first)).rowVersion,
        result,
        items,
        notes: result === 'failed' ? 'Footing depth short of the drawings.' : undefined,
      },
      signal,
      { now: RESULT_NOW },
    )
    expect(recorded.ok).toBe(true)
    expect((await row(first)).bookingStatus).toBe('none')
    expect(await slotFreed(handle.db, first)).toBe(true)
  })

  it('filters both indexes on the booking column only', async () =>
    expect(
      await indexPredicates(['inspections_slot_idx', 'inspections_one_open_reinspection_idx']),
    ).toEqual([
      "(booking_status = 'held'::text)",
      "(booking_status = ANY (ARRAY['pending'::text, 'held'::text]))",
    ]))
})
