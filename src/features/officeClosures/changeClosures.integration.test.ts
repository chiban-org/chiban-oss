import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { auditLog, officeClosures, rtkRequests } from '@/db/schema'
import {
  addOneOffClosure,
  removeOneOffClosure,
  setHolidayObserved,
} from '@/features/officeClosures/changeClosures'
import { insertRequest } from '@/features/rtk/requests'
import { type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import type { CivilDate } from '@/types/civilDate'
import { err, ok } from '@/types/result'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const at = (day: string) => new Date(`${day}T12:00:00Z`)
let handle: TestDb
let world: PermitWorld

async function requestReceived(receivedOn: string): Promise<string> {
  const { requestId } = await handle.db.transaction((tx) =>
    insertRequest(
      tx,
      {
        receivedOn: d(receivedOn),
        receivedVia: 'email',
        description: 'Minutes',
        residencyStatementRequired: false,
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

  it('refuses a legal holiday, already closed, with already_closed', async () => {
    expect(
      await addOneOffClosure(
        handle.db,
        world.admin,
        { closedOn: d('2027-07-05'), reason: 'Snow' },
        signal,
        at('2027-07-02'),
      ),
    ).toEqual(err('already_closed'))
  })

  it('accepts a Saturday and moves no deadline', async () => {
    expect(
      await addOneOffClosure(
        handle.db,
        world.admin,
        { closedOn: d('2027-07-10'), reason: 'Fair day' },
        signal,
        at('2027-07-02'),
      ),
    ).toEqual(ok({ movedClocks: 0, movedDeadlines: 0 }))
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

  it('answers already_closed, not an error, when two staff add the same day at once', async () => {
    const add = () =>
      addOneOffClosure(
        handle.db,
        world.admin,
        { closedOn: d('2027-07-07'), reason: 'Snow' },
        signal,
        at('2027-07-02'),
      )
    const results = await Promise.all([add(), add(), add()])
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    expect(results.filter((r) => !r.ok)).toEqual([err('already_closed'), err('already_closed')])
    expect(await handle.db.select().from(officeClosures)).toHaveLength(1)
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
