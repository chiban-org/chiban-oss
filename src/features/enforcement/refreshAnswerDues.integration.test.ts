import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { auditLog, orderServiceRecipients } from '@/db/schema'
import { listRecipient } from '@/features/enforcement/service'
import { addOneOffClosure } from '@/features/officeClosures/changeClosures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  completeService,
  type EnforcementWorld,
  issuedOrder,
  setupEnforcementWorld,
} from '@/test/enforcementFixtures'
import { makeTestStore } from '@/test/objectStore'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let world: EnforcementWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupEnforcementWorld(handle.db)
})
afterEach(async () => {
  await handle.drop()
})

async function dueOf(id: string): Promise<string | undefined> {
  const [row] = await handle.db
    .select()
    .from(orderServiceRecipients)
    .where(eq(orderServiceRecipients.id, id))
  return (row?.answerDue as { due: string } | null)?.due
}

describe('listing another recipient after a closure', () => {
  it('keeps the answered owner due and writes no audit row for it', async () => {
    const { store } = await makeTestStore()
    const order = await issuedOrder(handle.db, store, world)
    const served = await completeService(handle.db, store, world, order, '2027-06-17')
    expect(await dueOf(served.ownerId)).toBe('2027-07-07')
    await handle.db
      .update(orderServiceRecipients)
      .set({ answeredOn: '2027-07-06' })
      .where(eq(orderServiceRecipients.id, served.ownerId))
    await addOneOffClosure(
      handle.db,
      world.admin,
      { closedOn: '2027-07-07' as CivilDate, reason: 'Storm' },
      signal,
      new Date('2027-07-10T12:00:00Z'),
    )
    expect(await dueOf(served.ownerId)).toBe('2027-07-07')
    const listed = await listRecipient(
      handle.db,
      world.staff,
      {
        orderId: served.orderId,
        role: 'mortgagee_of_record',
        name: 'First Bank',
        address: '1 Main',
        source: 'Registry',
      },
      signal,
    )
    expect(listed.ok).toBe(true)
    expect(await dueOf(served.ownerId)).toBe('2027-07-07')
    const audits = await handle.db
      .select()
      .from(auditLog)
      .where(
        and(
          eq(auditLog.entityType, 'order_service_recipients'),
          eq(auditLog.entityId, served.ownerId),
        ),
      )
    expect(audits).toHaveLength(0)
  })
})
