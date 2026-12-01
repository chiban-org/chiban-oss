import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { officeClosures, rtkRequests } from '@/db/schema'
import { addOneOffClosure } from '@/features/officeClosures/changeClosures'
import { logRequest } from '@/features/rtk/requests'
import { type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled } from '@/test/lockWait'
import { staffActor } from '@/test/parcels'
import { pausedAfterFirstRead } from '@/test/pausedRead'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const at = (day: string) => new Date(`${day}T12:00:00Z`)
let handle: TestDb
let world: PermitWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
})
afterEach(async () => {
  await handle.drop()
})

describe('a records request logged while a closure is added', () => {
  it('ends with the deadline the closure moved', async () => {
    const custodian = await staffActor(handle.db, 'records_custodian')
    const closure: { running: Promise<unknown> } = { running: Promise.resolve() }
    const waited: { outcome: string } = { outcome: '' }
    const logged = await logRequest(
      pausedAfterFirstRead(handle.db, officeClosures, async () => {
        closure.running = addOneOffClosure(
          handle.db,
          world.admin,
          { closedOn: '2027-07-06' as CivilDate, reason: 'Snow' },
          signal,
          at('2027-07-02'),
        )
        waited.outcome = await blockedOrSettled(handle.db, closure.running)
      }),
      custodian,
      { receivedOn: '2027-07-01', receivedVia: 'email', description: 'Minutes' },
      signal,
      at('2027-07-02'),
    )
    if (!logged.ok) throw new Error(logged.error)
    await closure.running
    const [row] = await handle.db
      .select()
      .from(rtkRequests)
      .where(eq(rtkRequests.id, logged.value.requestId))
    expect(row?.openDueOn).toBe('2027-07-12')
    expect(row?.responseDue.due).toBe('2027-07-12')
    expect(waited.outcome).toBe('blocked')
  })
})
