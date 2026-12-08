import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { auditLog, orderServiceRecipients } from '@/db/schema'
import { recordEnforcementAppeal, resolveEnforcementAppeal } from '@/features/enforcement/appeals'
import { addOneOffClosure } from '@/features/officeClosures/changeClosures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  completeService,
  type EnforcementWorld,
  issuedOrder,
  setupEnforcementWorld,
} from '@/test/enforcementFixtures'
import { blockedOrSettled, heldBeforeCommit } from '@/test/lockWait'
import { makeTestStore } from '@/test/objectStore'
import type { CivilDate } from '@/types/civilDate'
import { ok } from '@/types/result'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const NOW = new Date('2027-07-06T15:00:00Z')
let handle: TestDb
let world: EnforcementWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupEnforcementWorld(handle.db)
})
afterEach(async () => {
  await handle.drop()
})

describe('an order annulled while a closure is being added', () => {
  it('keeps the annulled order recipient due and audits no move', async () => {
    const { store } = await makeTestStore()
    const order = await issuedOrder(handle.db, store, world, {
      issuedOn: '2027-06-10',
      correctiveDeadline: '2027-08-16',
    })
    const served = await completeService(handle.db, store, world, order, '2027-06-17')
    const filed = await recordEnforcementAppeal(
      handle.db,
      world.staff,
      {
        caseId: order.caseId,
        targetKind: 'order',
        targetId: order.orderId,
        filedOn: d('2027-06-20'),
        appellantName: 'Pat Owner',
      },
      signal,
      NOW,
    )
    if (!filed.ok) throw new Error(filed.error)
    const gate = heldBeforeCommit(handle.db)
    const annulment = resolveEnforcementAppeal(
      gate.db,
      world.staff,
      { appealId: filed.value.appealId, resolvedOn: d('2027-07-06'), outcome: 'annulled' },
      signal,
      NOW,
    )
    await Promise.race([gate.written, annulment])
    const closure = addOneOffClosure(
      handle.db,
      world.admin,
      { closedOn: d('2027-07-07'), reason: 'Storm' },
      signal,
      NOW,
    )
    const waited = await blockedOrSettled(handle.db, closure)
    gate.commit()
    expect((await annulment).ok).toBe(true)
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
