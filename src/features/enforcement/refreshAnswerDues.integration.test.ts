import { and, eq, ne } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { auditLog, clocks, orderServiceRecipients } from '@/db/schema'
import { recordAnswer } from '@/features/enforcement/answers'
import { listRecipient, recordRoleCheck } from '@/features/enforcement/service'
import { recordServiceEvent } from '@/features/enforcement/serviceEvents'
import { addOneOffClosure } from '@/features/officeClosures/changeClosures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  completeService,
  type EnforcementWorld,
  issuedOrder,
  SERVICE_CLOCK,
  setupEnforcementWorld,
  uploadProof,
} from '@/test/enforcementFixtures'
import { makeTestStore } from '@/test/objectStore'
import { instanceDueOf } from '@/test/packs/xx/vocabulary/clockStartsDues'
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
  return (await instanceDueOf(handle.db, id))?.due
}

describe('listing another recipient after a closure', () => {
  it('keeps the answered owner due and writes no audit row for it', async () => {
    const { store } = await makeTestStore()
    const order = await issuedOrder(handle.db, store, world)
    const served = await completeService(handle.db, store, world, order, '2027-06-17')
    expect(await dueOf(served.ownerId)).toBe('2027-07-07')
    const answered = await recordAnswer(
      handle.db,
      world.staff,
      {
        recipientId: served.ownerId,
        answeredOn: '2027-07-06',
        documentId: await uploadProof(handle.db, store, world.staff, order.caseId, 'Answer'),
      },
      signal,
      new Date('2027-07-06T15:00:00Z'),
    )
    expect(answered.ok).toBe(true)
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

describe('an answer recorded before the service is entered', () => {
  it('still gets its first answer due when the service is recorded', async () => {
    const { store } = await makeTestStore()
    const order = await issuedOrder(handle.db, store, world)
    const owner = await listRecipient(
      handle.db,
      world.staff,
      {
        orderId: order.orderId,
        role: 'record_owner',
        name: 'Pat Owner',
        address: '14 Birch Lane',
        source: 'CAMA owner',
      },
      signal,
    )
    if (!owner.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'owner not listed')
    const ownerId = owner.value.recipientId
    for (const role of [
      'taxpayer',
      'occupying_tenant',
      'person_in_control',
      'mortgagee_of_record',
    ] as const) {
      const checked = await recordRoleCheck(
        handle.db,
        world.staff,
        {
          orderId: order.orderId,
          role,
          outcome: role === 'taxpayer' ? 'same_as_owner' : 'none_exist',
          basis: 'Registry search on file',
          checkedOn: '2027-06-17',
        },
        signal,
      )
      expect(checked.ok).toBe(true)
    }
    const answer = await recordAnswer(
      handle.db,
      world.staff,
      {
        recipientId: ownerId,
        answeredOn: '2027-07-01',
        documentId: await uploadProof(
          handle.db,
          store,
          world.staff,
          order.caseId,
          'Answer',
          'court_document',
        ),
      },
      signal,
    )
    expect(answer.ok).toBe(true)
    const served = await recordServiceEvent(
      handle.db,
      world.staff,
      {
        orderId: order.orderId,
        recipientId: ownerId,
        method: 'in_hand',
        servedOn: '2027-06-17',
        serverName: 'Sheriff Dale',
        serverRole: 'sheriff',
        proofDocumentId: await uploadProof(handle.db, store, world.staff, order.caseId),
      },
      signal,
      SERVICE_CLOCK,
    )
    expect(served.ok).toBe(true)
    expect(await dueOf(ownerId)).toBe('2027-07-07')
    await addOneOffClosure(
      handle.db,
      world.admin,
      { closedOn: '2027-07-07' as CivilDate, reason: 'Storm' },
      signal,
      new Date('2027-07-10T12:00:00Z'),
    )
    expect(await dueOf(ownerId)).toBe('2027-07-07')
    const [clock] = await handle.db
      .select({ status: clocks.status, metOn: clocks.metOn })
      .from(clocks)
      .where(and(eq(clocks.instanceKey, ownerId), ne(clocks.status, 'superseded')))
    expect(clock).toEqual({ status: 'met', metOn: '2027-07-01' })
  })
})
