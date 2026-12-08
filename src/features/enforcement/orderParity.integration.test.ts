import { and, asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { auditLog, enforcementCases, enforcementOrders, orderServiceRecipients } from '@/db/schema'
import { recordAnswer } from '@/features/enforcement/answers'
import { markFindingCorrected } from '@/features/enforcement/findingChanges'
import { discardDraftOrder } from '@/features/enforcement/orders'
import type { ObjectStore } from '@/features/storage/objectStore'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  type EnforcementWorld,
  issuedOrder,
  must,
  setupEnforcementWorld,
} from '@/test/enforcementFixtures'
import {
  completeService,
  judgmentFor,
  makeStepper,
  uploadProof,
} from '@/test/enforcementServiceFixtures'
import { makeTestStore } from '@/test/objectStore'

const signal = new AbortController().signal
const LATER = new Date('2027-07-20T15:00:00Z')
let handle: TestDb
let store: ObjectStore
let world: EnforcementWorld

beforeEach(async () => {
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  world = await setupEnforcementWorld(handle.db)
})
afterEach(async () => {
  await handle.drop()
})

async function orderOf(orderId: string) {
  const [row] = await handle.db
    .select({ status: enforcementOrders.status, issuedOn: enforcementOrders.issuedOn })
    .from(enforcementOrders)
    .where(eq(enforcementOrders.id, orderId))
  return row
}

async function caseStatusOf(caseId: string) {
  const [row] = await handle.db
    .select({ status: enforcementCases.status })
    .from(enforcementCases)
    .where(eq(enforcementCases.id, caseId))
  return row?.status
}

async function orderAudits(orderId: string) {
  const rows = await handle.db
    .select({ action: auditLog.action })
    .from(auditLog)
    .where(and(eq(auditLog.entityType, 'enforcement_order'), eq(auditLog.entityId, orderId)))
    .orderBy(asc(auditLog.at))
  return rows.map((r) => r.action)
}

describe('enforcement orders as they run today', () => {
  it('drafts and issues an order, moving the case to order issued', async () => {
    const order = await issuedOrder(handle.db, store, world)
    expect(await orderOf(order.orderId)).toEqual({ status: 'issued', issuedOn: '2027-02-26' })
    expect(await caseStatusOf(order.caseId)).toBe('order_issued')
    expect(await orderAudits(order.orderId)).toEqual([
      'enforcement.order_drafted',
      'enforcement.order_issued',
    ])
  })

  it('discards a draft as withdrawn and leaves the case where it was', async () => {
    const draft = await issuedOrder(handle.db, store, world, { skipDesignation: true })
    must(
      await discardDraftOrder(
        handle.db,
        world.staff,
        { orderId: draft.orderId, expectedRowVersion: 1 },
        signal,
      ),
      'discard',
    )
    expect(await orderOf(draft.orderId)).toEqual({ status: 'withdrawn', issuedOn: null })
    expect(await caseStatusOf(draft.caseId)).toBe('violation_found')
    expect(await orderAudits(draft.orderId)).toEqual([
      'enforcement.order_drafted',
      'enforcement.order_draft_discarded',
    ])
  })

  it('serves the order when service completes and dates the answer from service', async () => {
    const order = await issuedOrder(handle.db, store, world)
    const served = await completeService(handle.db, store, world, order, '2027-03-01')
    expect((await orderOf(order.orderId))?.status).toBe('served')
    const [recipient] = await handle.db
      .select({ answerDue: orderServiceRecipients.answerDue })
      .from(orderServiceRecipients)
      .where(eq(orderServiceRecipients.id, served.ownerId))
    expect(recipient?.answerDue).toMatchObject({ startDate: '2027-03-01' })
  })

  it('records an answer on a served order', async () => {
    const order = await issuedOrder(handle.db, store, world)
    const served = await completeService(handle.db, store, world, order, '2027-03-01')
    const documentId = await uploadProof(handle.db, store, world.staff, order.caseId, 'Answer')
    must(
      await recordAnswer(
        handle.db,
        world.staff,
        { recipientId: served.ownerId, answeredOn: '2027-03-10', documentId },
        signal,
      ),
      'answer',
    )
    expect((await orderOf(order.orderId))?.status).toBe('answered')
  })

  it('walks court steps to judgment and takes the case into court', async () => {
    const order = await issuedOrder(handle.db, store, world)
    await completeService(handle.db, store, world, order, '2027-03-01')
    const step = makeStepper(handle.db, store, world, order, LATER)
    must(await step('filed_with_clerk', '2027-03-10'), 'file')
    expect((await orderOf(order.orderId))?.status).toBe('filed_with_court')
    expect(await caseStatusOf(order.caseId)).toBe('in_court')
    must(await step('motion_to_enforce', '2027-03-23'), 'motion')
    expect((await orderOf(order.orderId))?.status).toBe('motion_filed')
    must(await step('judgment', '2027-06-18', { judgmentOutcome: 'affirmed' }), 'judgment')
    expect((await orderOf(order.orderId))?.status).toBe('judgment')
    expect(await caseStatusOf(order.caseId)).toBe('in_court')
    expect(
      (await orderAudits(order.orderId)).filter((a) => a === 'enforcement.court_step'),
    ).toEqual(['enforcement.court_step', 'enforcement.court_step', 'enforcement.court_step'])
  })

  it('annuls the order on an annulling judgment', async () => {
    const order = await issuedOrder(handle.db, store, world)
    await judgmentFor(handle.db, store, world, order, 'annulled')
    expect((await orderOf(order.orderId))?.status).toBe('annulled')
  })

  it('marks the order complied when its finding is corrected', async () => {
    const order = await issuedOrder(handle.db, store, world)
    must(
      await markFindingCorrected(
        handle.db,
        world.staff,
        { findingId: order.findingId, correctedOn: '2027-03-20', note: '' },
        signal,
      ),
      'correct',
    )
    expect((await orderOf(order.orderId))?.status).toBe('complied')
    expect(await caseStatusOf(order.caseId)).toBe('order_issued')
    expect((await orderAudits(order.orderId)).at(-1)).toBe('enforcement.order_complied')
  })
})
