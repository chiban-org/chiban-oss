import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { auditLog, clocks, officeClosures, rtkRequests } from '@/db/schema'
import { createClock } from '@/features/clocks/startClocks'
import {
  addOneOffClosure,
  removeOneOffClosure,
  setHolidayObserved,
} from '@/features/officeClosures/changeClosures'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { setActivePackForTest } from '@/features/packs/registry'
import { insertRequest } from '@/features/rtk/requests'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_PACK } from '@/test/packs/xx'
import type { CivilDate } from '@/types/civilDate'
import { err, ok } from '@/types/result'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const at = (day: string) => new Date(`${day}T12:00:00Z`)
let handle: TestDb
let world: PermitWorld
let xxApplicationId = ''

async function requestReceived(receivedOn: string): Promise<string> {
  const { requestId } = await handle.db.transaction((tx) =>
    insertRequest(
      tx,
      {
        receivedOn: d(receivedOn),
        receivedVia: 'email',
        description: 'Minutes',
        createdBy: world.admin.userId,
      },
      { kind: 'user', userId: world.admin.userId },
      signal,
    ),
  )
  return requestId
}

async function requestDue(id: string): Promise<{ responseDue: string; openDueOn: string | null }> {
  const [row] = await handle.db.select().from(rtkRequests).where(eq(rtkRequests.id, id))
  return {
    responseDue: (row?.responseDue as { due: string }).due,
    openDueOn: row?.openDueOn ?? null,
  }
}

async function onlyClosure() {
  const rows = await handle.db.select().from(officeClosures)
  expect(rows).toHaveLength(1)
  return rows[0]
}

async function auditActions(): Promise<string[]> {
  const rows = await handle.db.select().from(auditLog)
  return rows.map((row) => row.action)
}

describe('changing closures in New Hampshire', () => {
  beforeEach(async () => {
    handle = await makeTestDb()
    world = await setupPermitWorld(handle.db)
  })
  afterEach(async () => {
    await handle.drop()
  })

  it('adding a closure on 2027-07-07 moves an open records request from 2027-07-09 to 2027-07-12', async () => {
    const id = await requestReceived('2027-07-01')
    expect(
      await addOneOffClosure(
        handle.db,
        world.admin,
        { closedOn: d('2027-07-07'), reason: 'Snow' },
        signal,
        at('2027-07-02'),
      ),
    ).toEqual(ok({ movedClocks: 0, movedDeadlines: 1 }))
    expect(await requestDue(id)).toEqual({ responseDue: '2027-07-12', openDueOn: '2027-07-12' })
    expect(await auditActions()).toContain('office_closure.added')
    const moved = (await handle.db.select().from(auditLog)).find(
      (row) => row.action === 'subject_due.office_closure',
    )
    expect(moved?.after).toMatchObject({ closedOn: '2027-07-07' })
  })

  it('removing it the next day leaves the request due 2027-07-12 and stamps the removal day', async () => {
    const id = await requestReceived('2027-07-01')
    await addOneOffClosure(
      handle.db,
      world.admin,
      { closedOn: d('2027-07-07'), reason: 'Snow' },
      signal,
      at('2027-07-02'),
    )
    const closure = await onlyClosure()
    expect(
      await removeOneOffClosure(
        handle.db,
        world.admin,
        { closureId: closure?.id ?? '' },
        signal,
        at('2027-07-03'),
      ),
    ).toEqual(ok(null))
    expect(await requestDue(id)).toEqual({ responseDue: '2027-07-12', openDueOn: '2027-07-12' })
    expect((await onlyClosure())?.removedOn).toBe('2027-07-03')
    expect(await auditActions()).toContain('office_closure.removed')
  })

  it('a request received after the removal day is counted without the closure', async () => {
    await addOneOffClosure(
      handle.db,
      world.admin,
      { closedOn: d('2027-07-07'), reason: 'Snow' },
      signal,
      at('2027-07-02'),
    )
    await removeOneOffClosure(
      handle.db,
      world.admin,
      { closureId: (await onlyClosure())?.id ?? '' },
      signal,
      at('2027-07-03'),
    )
    expect((await requestDue(await requestReceived('2027-07-06'))).responseDue).toBe('2027-07-13')
  })

  it.each([
    '2027-07-10',
    '2027-07-05',
  ])('refuses %s, already closed, with already_closed', async (day) => {
    expect(
      await addOneOffClosure(
        handle.db,
        world.admin,
        { closedOn: d(day), reason: 'Snow' },
        signal,
        at('2027-07-02'),
      ),
    ).toEqual(err('already_closed'))
  })

  it('refuses a second closure on the same day with already_closed', async () => {
    await addOneOffClosure(
      handle.db,
      world.admin,
      { closedOn: d('2027-07-07'), reason: 'Snow' },
      signal,
      at('2027-07-02'),
    )
    expect(
      await addOneOffClosure(
        handle.db,
        world.admin,
        { closedOn: d('2027-07-07'), reason: 'Ice' },
        signal,
        at('2027-07-02'),
      ),
    ).toEqual(err('already_closed'))
  })

  it('refuses a reason of only spaces with reason_required', async () => {
    expect(
      await addOneOffClosure(
        handle.db,
        world.admin,
        { closedOn: d('2027-07-07'), reason: '   ' },
        signal,
        at('2027-07-02'),
      ),
    ).toEqual(err('reason_required'))
  })

  it('refuses staff without config.edit and writes nothing', async () => {
    expect(
      await addOneOffClosure(
        handle.db,
        world.staff,
        { closedOn: d('2027-07-07'), reason: 'Snow' },
        signal,
        at('2027-07-02'),
      ),
    ).toEqual(err('forbidden'))
    expect(await handle.db.select().from(officeClosures)).toEqual([])
  })

  it('refuses removing a closure that does not exist or was already removed with not_found', async () => {
    expect(
      await removeOneOffClosure(
        handle.db,
        world.admin,
        { closureId: '00000000-0000-4000-8000-000000000000' },
        signal,
        at('2027-07-02'),
      ),
    ).toEqual(err('not_found'))
  })

  it('refuses an NH holiday key with not_optional_holiday', async () => {
    expect(
      await setHolidayObserved(
        handle.db,
        world.admin,
        { holidayKey: 'christmas', observed: true },
        signal,
        at('2027-07-02'),
      ),
    ).toEqual(err('not_optional_holiday'))
  })
})

describe('changing closures in the xx pack', () => {
  beforeAll(() => {
    setActivePackForTest(XX_PACK)
  })
  afterAll(() => {
    setActivePackForTest(null)
  })
  beforeEach(async () => {
    setActivePackForTest(null)
    handle = await makeTestDb()
    world = await setupPermitWorld(handle.db)
    xxApplicationId = (await makeApplication(handle.db, world)).applicationId
    setActivePackForTest(XX_PACK)
  })
  afterEach(async () => {
    await handle.drop()
  })

  async function startedClock(ruleKey: string, onDate: string): Promise<string> {
    const applicationId = xxApplicationId
    const pack = loadPack()
    const rule = ruleByKey(pack, ruleKey)
    if (rule.kind !== 'clock') throw new Error('not a clock')
    return await handle.db.transaction((tx) =>
      createClock(
        tx,
        {
          applicationId,
          rule,
          facts: { classification: null, dwellingUnits: null, afterTheFact: false },
          event: rule.startEvent,
          onDate: d(onDate),
          pack,
        },
        signal,
      ),
    )
  }

  async function currentDueOf(id: string): Promise<string | undefined> {
    const [row] = await handle.db.select().from(clocks).where(eq(clocks.id, id))
    return row?.currentDue
  }

  it('observing Lantern Day moves an xx.bp.decision clock started 2027-09-23 from 2027-10-14 to 2027-10-15', async () => {
    const clockId = await startedClock('xx.bp.decision', '2027-09-23')
    expect(await currentDueOf(clockId)).toBe('2027-10-14')
    expect(
      await setHolidayObserved(
        handle.db,
        world.admin,
        { holidayKey: 'lantern_day', observed: true },
        signal,
        at('2027-10-01'),
      ),
    ).toEqual(ok({ movedClocks: 1, movedDeadlines: 0 }))
    expect(await currentDueOf(clockId)).toBe('2027-10-15')
    expect(await auditActions()).toContain('office_holiday.observed')
  })

  it('observing it twice is a no-op and not observing it moves nothing', async () => {
    const clockId = await startedClock('xx.bp.decision', '2027-09-23')
    const observe = (observed: boolean) =>
      setHolidayObserved(
        handle.db,
        world.admin,
        { holidayKey: 'lantern_day', observed },
        signal,
        at('2027-10-01'),
      )
    await observe(true)
    expect(await observe(true)).toEqual(ok({ movedClocks: 0, movedDeadlines: 0 }))
    expect(await observe(false)).toEqual(ok({ movedClocks: 0, movedDeadlines: 0 }))
    expect(await observe(false)).toEqual(ok({ movedClocks: 0, movedDeadlines: 0 }))
    expect(await currentDueOf(clockId)).toBe('2027-10-15')
    expect(await auditActions()).toContain('office_holiday.not_observed')
  })
})
