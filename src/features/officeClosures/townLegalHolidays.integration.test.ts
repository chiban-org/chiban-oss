import { KY_PACK } from '@packs/ky'
import { NH_PACK } from '@packs/nh'
import { and, eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { auditLog, clocks, officeClosures, rtkRequests } from '@/db/schema'
import { computeDue } from '@/features/clocks/computeDue'
import {
  addOneOffClosure,
  type ClosureError,
  removeOneOffClosure,
} from '@/features/officeClosures/changeClosures'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import {
  addTownLegalHoliday,
  removeTownLegalHoliday,
} from '@/features/officeClosures/townLegalHolidays'
import { setActivePackForTest } from '@/features/packs/registry'
import { logRequest } from '@/features/rtk/requests'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'
import { err } from '@/types/result'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const NOW = new Date('2027-11-01T12:00:00Z')
const PROCLAIMED = {
  closedOn: d('2027-11-26'),
  reason: 'Day of thanksgiving proclaimed by the Governor',
  closesBooking: true,
}
let handle: TestDb
let world: PermitWorld
let applicationId = ''

beforeAll(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
  applicationId = (await makeApplication(handle.db, world)).applicationId
})
beforeEach(async () => {
  await handle.db.delete(clocks)
  await handle.db.delete(officeClosures)
  await handle.db.delete(rtkRequests)
  setActivePackForTest(KY_PACK)
})
afterEach(() => {
  setActivePackForTest(null)
})
afterAll(async () => {
  await handle.drop()
})

async function dueFrom(start: string, days: number): Promise<string> {
  const calendar = await loadTownCalendar(handle.db, signal)
  return computeDue({
    start: d(start),
    length: { unit: 'business_days', value: days },
    direction: 'after',
    clockType: 'action_due',
    holidays: calendar.current,
    policy: calendar.policy,
  }).due
}

describe('a town legal holiday', () => {
  it('skips and rolls a town legal holiday like a statutory one', async () => {
    expect(await dueFrom('2027-11-22', 5)).toBe('2027-11-30')
    const added = await addTownLegalHoliday(handle.db, world.admin, PROCLAIMED, signal, NOW)
    expect(added.ok).toBe(true)
    expect(await dueFrom('2027-11-22', 5)).toBe('2027-12-01')
  })

  it('refuses a town legal holiday under NH', async () => {
    setActivePackForTest(NH_PACK)
    expect(await addTownLegalHoliday(handle.db, world.admin, PROCLAIMED, signal, NOW)).toEqual(
      err('no_legal_holidays' satisfies ClosureError),
    )
  })

  it('refuses a day that is already a legal holiday and a day that is already added', async () => {
    const onThanksgiving = { ...PROCLAIMED, closedOn: d('2027-11-25') }
    expect(await addTownLegalHoliday(handle.db, world.admin, onThanksgiving, signal, NOW)).toEqual(
      err('already_closed'),
    )
    expect((await addTownLegalHoliday(handle.db, world.admin, PROCLAIMED, signal, NOW)).ok).toBe(
      true,
    )
    expect(await addTownLegalHoliday(handle.db, world.admin, PROCLAIMED, signal, NOW)).toEqual(
      err('already_closed'),
    )
    expect(
      await addOneOffClosure(
        handle.db,
        world.admin,
        { closedOn: d('2027-11-26'), reason: 'Snow' },
        signal,
        NOW,
      ),
    ).toEqual(err('already_closed'))
  })

  it('needs a reason and the config.edit capability, and writes an audit row', async () => {
    expect(
      await addTownLegalHoliday(
        handle.db,
        world.admin,
        { ...PROCLAIMED, reason: ' ' },
        signal,
        NOW,
      ),
    ).toEqual(err('reason_required'))
    const stranger = await staffActor(handle.db, 'applicant')
    expect(await addTownLegalHoliday(handle.db, stranger, PROCLAIMED, signal, NOW)).toEqual(
      err('forbidden'),
    )
    await addTownLegalHoliday(handle.db, world.admin, PROCLAIMED, signal, NOW)
    const actions = (await handle.db.select().from(auditLog)).map((row) => row.action)
    expect(actions).toContain('town_legal_holiday.added')
  })
})

async function openClock(startDate: string, due: string): Promise<string> {
  const [row] = await handle.db
    .insert(clocks)
    .values({
      applicationId,
      caseKind: 'application',
      caseId: applicationId,
      ruleKey: 'ky.records.response',
      ruleVersion: 1,
      packVersion: '1',
      startEvent: 'rtk_request_received',
      startDate,
      lengthUnit: 'business_days',
      lengthValue: 5,
      countingMethod: 'stored',
      computedDue: due,
      currentDue: due,
      source: 'pack_rule',
      status: 'running',
    })
    .returning({ id: clocks.id })
  return row?.id ?? ''
}

async function currentDueOf(id: string): Promise<string | null | undefined> {
  const [row] = await handle.db.select().from(clocks).where(eq(clocks.id, id))
  return row?.currentDue
}

async function addedId(): Promise<string> {
  const [row] = await handle.db.select().from(officeClosures)
  return row?.id ?? ''
}

describe('open clocks and a town legal holiday', () => {
  it('re-dates a clock that spans the day and one that ends on it', async () => {
    const spanning = await openClock('2027-11-22', '2027-11-30')
    const ending = await openClock('2027-11-18', '2027-11-26')
    const added = await addTownLegalHoliday(handle.db, world.admin, PROCLAIMED, signal, NOW)
    expect(added).toEqual({ ok: true, value: { movedClocks: 2, movedDeadlines: 0 } })
    expect(await currentDueOf(spanning)).toBe('2027-12-01')
    expect(await currentDueOf(ending)).toBe('2027-11-29')
  })

  it('moves nothing back when the town legal holiday is removed', async () => {
    const spanning = await openClock('2027-11-22', '2027-11-30')
    await addTownLegalHoliday(handle.db, world.admin, PROCLAIMED, signal, NOW)
    const removed = await removeTownLegalHoliday(
      handle.db,
      world.admin,
      { closureId: await addedId() },
      signal,
      NOW,
    )
    expect(removed.ok).toBe(true)
    expect(await currentDueOf(spanning)).toBe('2027-12-01')
    expect(await dueFrom('2027-11-22', 5)).toBe('2027-11-30')
  })

  it('refuses a removal of something that is not an active town legal holiday', async () => {
    await handle.db.insert(officeClosures).values({
      kind: 'one_off',
      closedOn: '2027-11-29',
      reason: 'Snow',
      addedOn: '2027-11-01',
      addedBy: world.admin.userId,
    })
    expect(
      await removeTownLegalHoliday(
        handle.db,
        world.admin,
        { closureId: await addedId() },
        signal,
        NOW,
      ),
    ).toEqual(err('not_found'))
  })

  it('needs the capability and writes an audit row', async () => {
    await addTownLegalHoliday(handle.db, world.admin, PROCLAIMED, signal, NOW)
    const closureId = await addedId()
    const stranger = await staffActor(handle.db, 'applicant')
    expect(await removeTownLegalHoliday(handle.db, stranger, { closureId }, signal, NOW)).toEqual(
      err('forbidden'),
    )
    await removeTownLegalHoliday(handle.db, world.admin, { closureId }, signal, NOW)
    const actions = (await handle.db.select().from(auditLog)).map((row) => row.action)
    expect(actions).toContain('town_legal_holiday.removed')
  })
})

describe('a proclaimed holiday on a day already closed one-off', () => {
  it('records the holiday beside the closure and moves the open deadlines that span the day', async () => {
    const closed = await addOneOffClosure(
      handle.db,
      world.admin,
      { closedOn: d('2027-11-26'), reason: 'Water main' },
      signal,
      NOW,
    )
    expect(closed.ok).toBe(true)
    const custodian = await staffActor(handle.db, 'records_custodian')
    const logged = await logRequest(
      handle.db,
      custodian,
      { receivedOn: d('2027-11-22'), receivedVia: 'mail', description: 'Minutes' },
      signal,
      new Date('2027-11-23T12:00:00Z'),
    )
    if (!logged.ok) throw new Error(logged.error)
    expect(logged.value.due).toBe('2027-11-30')
    const spanning = await openClock('2027-11-22', '2027-11-30')
    expect(await addTownLegalHoliday(handle.db, world.admin, PROCLAIMED, signal, NOW)).toEqual({
      ok: true,
      value: { movedClocks: 2, movedDeadlines: 0 },
    })
    expect(await currentDueOf(spanning)).toBe('2027-12-01')
    const [request] = await handle.db
      .select({ currentDue: clocks.currentDue })
      .from(clocks)
      .where(and(eq(clocks.caseKind, 'records_request'), eq(clocks.caseId, logged.value.requestId)))
    expect(request?.currentDue).toBe('2027-12-01')
    const oneOff = await handle.db
      .select({ id: officeClosures.id })
      .from(officeClosures)
      .where(eq(officeClosures.kind, 'one_off'))
    expect(
      (
        await removeOneOffClosure(
          handle.db,
          world.admin,
          { closureId: oneOff[0]?.id ?? '' },
          signal,
          NOW,
        )
      ).ok,
    ).toBe(true)
    expect(await dueFrom('2027-11-22', 5)).toBe('2027-12-01')
  })
})
