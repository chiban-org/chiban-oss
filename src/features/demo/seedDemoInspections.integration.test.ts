import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  applications,
  certificatesOfOccupancy,
  documents,
  inspections,
  inspectorCalendars,
} from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { type SeedDemoDeps, seedDemo } from '@/features/demo/seedDemo'
import { loadScheduleBoard } from '@/features/inspections/boardData'
import { getDayList } from '@/features/inspections/dayList'
import { getPublicParcelView } from '@/features/parcels/publicParcelView'
import { makeTestDb, type TestDb } from '@/test/db'
import { DEMO_SEED_INSTANT, demoSeedDeps, useDemoStoryClock } from '@/test/demoSeedDeps'
import { countDemoRows, demoActorOf } from '@/test/demoSeedFixture'
import type { CivilDate } from '@/types/civilDate'

let handle: TestDb
const signal = new AbortController().signal
let SEED_DEPS: SeedDemoDeps

beforeAll(async () => {
  useDemoStoryClock()
  handle = await makeTestDb()
  SEED_DEPS = await demoSeedDeps()
  await seedDemo(handle.db, signal, SEED_DEPS)
})
afterAll(async () => {
  vi.useRealTimers()
  await handle.drop()
})

async function actorOf(local: string): Promise<Actor> {
  return await demoActorOf(handle, local)
}

describe('seeded inspections', () => {
  const SEEDED_DAY = '2026-11-04'

  it('seeds a building official who holds the staff and inspector roles and has one inspection due', async () => {
    const official = await actorOf('official')
    expect([...official.roles].sort()).toEqual(['inspector', 'staff'])
    const rows = await handle.db
      .select({
        number: applications.number,
        state: applications.state,
        status: inspections.status,
        date: inspections.scheduledDate,
        minute: inspections.startMinute,
      })
      .from(inspections)
      .innerJoin(applications, eq(applications.id, inspections.applicationId))
      .where(eq(inspections.inspectorUserId, official.userId))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      state: 'issued',
      status: 'scheduled',
      date: SEEDED_DAY,
      minute: 630,
    })
    expect(rows[0]?.number).not.toBe('BP-2025-0001')
  })

  it('seeded inspector day list for the seeded date has two stops', async () => {
    const inspector = await actorOf('inspector')
    const list = await getDayList(
      handle.db,
      inspector,
      { inspectorUserId: inspector.userId, date: SEEDED_DAY as CivilDate },
      signal,
      { now: DEMO_SEED_INSTANT },
    )
    expect(list.ok && list.value.map((s) => s.status)).toEqual(['scheduled', 'scheduled'])
    expect(list.ok && list.value.some((s) => s.isReinspection)).toBe(true)
    expect(list.ok && list.value.find((s) => s.isReinspection)?.previousFailureNotes).toContain(
      'blocking',
    )
  })

  it('seeded schedule board lists one unscheduled portal request', async () => {
    const staff = await actorOf('staff')
    const board = await loadScheduleBoard(handle.db, staff, signal, { now: DEMO_SEED_INSTANT })
    if (!board.ok) throw new Error('board')
    expect(board.value.requests).toHaveLength(1)
    expect(board.value.requests[0]?.channel).toBe('portal')
  })

  it('seeds a failed framing inspection with notes and one photo, and a passed final with a certificate', async () => {
    const failed = (await handle.db.select().from(inspections)).filter((i) => i.status === 'failed')
    expect(failed).toHaveLength(1)
    expect(failed[0]).toMatchObject({ inspectionType: 'framing' })
    expect(failed[0]?.resultNotes).toContain('blocking')
    const photos = (await handle.db.select().from(documents)).filter(
      (doc) => doc.docKind === 'inspection_photo',
    )
    expect(photos).toHaveLength(1)
    const certs = await handle.db.select().from(certificatesOfOccupancy)
    expect(certs).toHaveLength(1)
    expect(certs[0]?.number).toMatch(/^CO-2026-0001$/)
  })

  it('the permit under appeal shows its cancelled inspection', async () => {
    const cancelled = (await handle.db.select().from(inspections)).filter(
      (i) => i.status === 'cancelled',
    )
    expect(cancelled).toHaveLength(1)
    expect(cancelled[0]?.cancelReason).toBe('permit_suspended')
  })

  it('public parcel history lists inspections without notes or contact', async () => {
    const alias = await handle.db.query.parcelAliases.findFirst({
      where: (a, { eq }) => eq(a.value, '007006000000'),
    })
    const view = await getPublicParcelView(handle.db, alias?.parcelId ?? '', new Date(), signal)
    if (!view.ok) throw new Error('public view')
    const rows = view.value.history.own.filter((r) => r.kind === 'inspection')
    expect(rows.map((r) => r.status.label).sort()).toEqual(['Failed', 'Scheduled'])
    const text = JSON.stringify(rows)
    expect(text).not.toContain('blocking')
    expect(text).not.toContain('Contact')
  })

  it('inspector calendar is an email invite to the seeded inspector', async () => {
    const rows = await handle.db.select().from(inspectorCalendars)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ kind: 'ics_email', email: 'inspector@alderpond.example' })
  })
})
