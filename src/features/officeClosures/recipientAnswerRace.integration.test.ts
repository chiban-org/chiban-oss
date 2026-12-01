import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { auditLog, orderServiceRecipients } from '@/db/schema'
import { recordAnswer } from '@/features/enforcement/answers'
import { addOneOffClosure } from '@/features/officeClosures/changeClosures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  completeService,
  type EnforcementWorld,
  issuedOrder,
  setupEnforcementWorld,
  uploadProof,
} from '@/test/enforcementFixtures'
import { blockedOrSettled, heldBeforeCommit } from '@/test/lockWait'
import { makeTestStore } from '@/test/objectStore'
import type { CivilDate } from '@/types/civilDate'
import { ok } from '@/types/result'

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

describe('an answer recorded while a closure is being added', () => {
  it('keeps the answered recipient due and audits no move', async () => {
    const { store } = await makeTestStore()
    const order = await issuedOrder(handle.db, store, world)
    const served = await completeService(handle.db, store, world, order, '2027-06-17')
    const documentId = await uploadProof(
      handle.db,
      store,
      world.staff,
      order.caseId,
      'Answer',
      'court_document',
    )
    const gate = heldBeforeCommit(handle.db)
    const answer = recordAnswer(
      gate.db,
      world.staff,
      { recipientId: served.ownerId, answeredOn: '2027-07-06', documentId },
      signal,
    )
    await Promise.race([gate.written, answer])
    const closure = addOneOffClosure(
      handle.db,
      world.admin,
      { closedOn: '2027-07-07' as CivilDate, reason: 'Storm' },
      signal,
      new Date('2027-07-10T12:00:00Z'),
    )
    const waited = await blockedOrSettled(handle.db, closure)
    gate.commit()
    expect((await answer).ok).toBe(true)
    expect(await closure).toEqual(ok({ movedClocks: 0, movedDeadlines: 0 }))
    const [owner] = await handle.db
      .select()
      .from(orderServiceRecipients)
      .where(eq(orderServiceRecipients.id, served.ownerId))
    expect((owner?.answerDue as { due: string } | null)?.due).toBe('2027-07-07')
    const moves = await handle.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, 'subject_due.office_closure'))
    expect(moves).toHaveLength(0)
    expect(waited).toBe('blocked')
  })
})
