import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { officeClosures, rtkRequests } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { insertRequest } from '@/features/rtk/requests'
import { makeTestDb, type TestDb } from '@/test/db'
import { seedParcelWorld, staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let admin: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  await seedParcelWorld(handle.db)
  admin = await staffActor(handle.db, 'admin')
})
afterEach(async () => {
  await handle.drop()
})

async function closureRow(row: { closedOn: string; removedOn: string | null }): Promise<void> {
  await handle.db.insert(officeClosures).values({
    kind: 'one_off',
    closedOn: row.closedOn,
    reason: 'Storm',
    addedOn: '2027-06-01',
    addedBy: admin.userId,
    removedOn: row.removedOn,
    removedBy: row.removedOn === null ? null : admin.userId,
  })
}

async function dueFor(receivedOn: string): Promise<{ responseDue: string; openDueOn: string }> {
  const { requestId } = await handle.db.transaction((tx) =>
    insertRequest(
      tx,
      {
        receivedOn: receivedOn as CivilDate,
        receivedVia: 'email',
        description: 'Minutes',
        residencyStatementRequired: false,
        createdBy: admin.userId,
      },
      { kind: 'user', userId: admin.userId },
      signal,
    ),
  )
  const rows = await handle.db.select().from(rtkRequests)
  const row = rows.find((r) => r.id === requestId)
  return {
    responseDue: (row?.responseDue as { due: string }).due,
    openDueOn: row?.openDueOn ?? '',
  }
}

describe('records request due dates count with the town calendar', () => {
  it('a request received 2027-07-01 is due 2027-07-09 with no closures', async () => {
    expect(await dueFor('2027-07-01')).toEqual({
      responseDue: '2027-07-09',
      openDueOn: '2027-07-09',
    })
  })
  it('an active closure on 2027-07-07 makes it due 2027-07-12', async () => {
    await closureRow({ closedOn: '2027-07-07', removedOn: null })
    expect(await dueFor('2027-07-01')).toEqual({
      responseDue: '2027-07-12',
      openDueOn: '2027-07-12',
    })
  })
  it('a request received 2027-07-06 after that closure was removed on 2027-07-03 is due 2027-07-13', async () => {
    await closureRow({ closedOn: '2027-07-07', removedOn: '2027-07-03' })
    expect(await dueFor('2027-07-06')).toEqual({
      responseDue: '2027-07-13',
      openDueOn: '2027-07-13',
    })
  })
  it('a request received 2027-07-02 and logged after that removal keeps the closure and is due 2027-07-13', async () => {
    await closureRow({ closedOn: '2027-07-07', removedOn: '2027-07-03' })
    expect(await dueFor('2027-07-02')).toEqual({
      responseDue: '2027-07-13',
      openDueOn: '2027-07-13',
    })
  })
})
