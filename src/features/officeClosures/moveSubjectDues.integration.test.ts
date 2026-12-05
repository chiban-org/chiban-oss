import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  auditLog,
  clocks,
  enforcementOrders,
  officeClosures,
  operationOfLawOutcomes,
  orderCourtSteps,
  orderServiceRecipients,
  rtkRequests,
} from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { moveOpenClocks } from '@/features/officeClosures/moveOpenClocks'
import { moveOpenSubjectDues } from '@/features/officeClosures/moveSubjectDues'
import { insertRequest } from '@/features/rtk/requests'
import type { ObjectStore } from '@/features/storage/objectStore'
import { makeApplication, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  completeService,
  type EnforcementWorld,
  issuedOrder,
  makeStepper,
  setupEnforcementWorld,
} from '@/test/enforcementFixtures'
import { makeTestStore } from '@/test/objectStore'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const systemActor = { kind: 'system', job: 'office-closure' } as const
let handle: TestDb
let store: ObjectStore
let world: EnforcementWorld
let admin: Actor

beforeEach(async () => {
  handle = await makeTestDb()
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

async function requestReceived(receivedOn: string): Promise<string> {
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
  return requestId
}

async function requestDue(id: string): Promise<{ responseDue: string; openDueOn: string | null }> {
  const [row] = await handle.db.select().from(rtkRequests).where(eq(rtkRequests.id, id))
  return {
    responseDue: (row?.responseDue as { due: string }).due,
    openDueOn: row?.openDueOn ?? null,
  }
}

async function runMove(closedOn?: CivilDate): Promise<number> {
  return await handle.db.transaction(
    async (tx) =>
      await moveOpenSubjectDues(
        tx,
        systemActor,
        await loadTownCalendar(tx, signal),
        signal,
        closedOn,
      ),
  )
}

async function answerDueOf(id: string): Promise<string | undefined> {
  const [row] = await handle.db
    .select()
    .from(orderServiceRecipients)
    .where(eq(orderServiceRecipients.id, id))
  return (row?.answerDue as { due: string } | null)?.due
}

describe('moveOpenSubjectDues', () => {
  beforeEach(async () => {
    store = (await makeTestStore()).store
    world = await setupEnforcementWorld(handle.db)
    admin = world.admin
  })

  it('moves an open records response and its open due date from 2027-07-09 to 2027-07-12', async () => {
    const id = await requestReceived('2027-07-01')
    await closureRow({ closedOn: '2027-07-07', removedOn: null })
    expect(await runMove('2027-07-07' as CivilDate)).toBe(1)
    expect(await requestDue(id)).toEqual({ responseDue: '2027-07-12', openDueOn: '2027-07-12' })
    const [audit] = await handle.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, 'subject_due.office_closure'))
    expect(audit).toMatchObject({
      entityType: 'rtk_requests',
      entityId: id,
      before: { due: '2027-07-09' },
      after: { due: '2027-07-12', closedOn: '2027-07-07' },
    })
  })

  it('leaves a request that has been responded to', async () => {
    const id = await requestReceived('2027-07-01')
    await handle.db
      .update(rtkRequests)
      .set({ status: 'responded', openDueOn: null })
      .where(eq(rtkRequests.id, id))
    await closureRow({ closedOn: '2027-07-07', removedOn: null })
    expect(await runMove()).toBe(0)
    expect(await requestDue(id)).toEqual({ responseDue: '2027-07-09', openDueOn: null })
  })

  it('moves an unanswered answer due from 2027-07-07 to 2027-07-08 and leaves an answered one', async () => {
    const served = await completeService(
      handle.db,
      store,
      world,
      await issuedOrder(handle.db, store, world),
      '2027-06-17',
    )
    const [owner] = await handle.db
      .select()
      .from(orderServiceRecipients)
      .where(eq(orderServiceRecipients.id, served.ownerId))
    const [answered] = await handle.db
      .insert(orderServiceRecipients)
      .values({
        orderId: served.orderId,
        role: 'mortgagee_of_record',
        name: 'First Bank',
        address: '1 Main Street',
        source: 'Registry',
        answerDue: owner?.answerDue,
        answeredOn: '2027-07-05',
      })
      .returning({ id: orderServiceRecipients.id })
    await closureRow({ closedOn: '2027-07-07', removedOn: null })
    expect(await runMove()).toBe(1)
    expect(await answerDueOf(served.ownerId)).toBe('2027-07-08')
    expect(await answerDueOf(answered?.id ?? '')).toBe('2027-07-07')
  })

  it('leaves the unanswered recipient of an annulled order and audits no move', async () => {
    const served = await completeService(
      handle.db,
      store,
      world,
      await issuedOrder(handle.db, store, world),
      '2027-06-17',
    )
    await handle.db
      .update(enforcementOrders)
      .set({ status: 'annulled' })
      .where(eq(enforcementOrders.id, served.orderId))
    await closureRow({ closedOn: '2027-07-07', removedOn: null })
    expect(await runMove()).toBe(0)
    expect(await answerDueOf(served.ownerId)).toBe('2027-07-07')
    const audits = await handle.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, 'subject_due.office_closure'))
    expect(audits).toHaveLength(0)
  })

  it('moves a stored judgment appeal due from 2027-07-06 to 2027-07-07', async () => {
    const order = await issuedOrder(handle.db, store, world)
    const step = makeStepper(handle.db, store, world, order, new Date('2027-07-20T15:00:00Z'))
    await completeService(handle.db, store, world, order, '2027-03-01')
    await step('filed_with_clerk', '2027-03-10')
    await step('motion_to_enforce', '2027-03-23')
    const judgment = await step('judgment', '2027-06-18', { judgmentOutcome: 'affirmed' })
    if (!judgment.ok) throw new Error(JSON.stringify(judgment.error))
    await closureRow({ closedOn: '2027-07-06', removedOn: null })
    expect(await runMove()).toBe(1)
    const [stored] = await handle.db
      .select()
      .from(orderCourtSteps)
      .where(eq(orderCourtSteps.id, judgment.value.stepId))
    expect(stored?.appealDue).toMatchObject({ due: '2027-07-07' })
  })
})

describe('a closure that lands inside open and closed deadlines', () => {
  it('moves the open request and leaves the lapsed clock, the responded request and the recorded refusal', async () => {
    const permitWorld = await setupPermitWorld(handle.db)
    admin = permitWorld.admin
    const { applicationId } = await makeApplication(handle.db, permitWorld)
    const lapsed = {
      ruleKey: 'nh.rtk.response',
      ruleVersion: 1,
      packVersion: '1',
      startEvent: 'records_request_received',
      startDate: '2027-07-01',
      lengthUnit: 'business_days',
      lengthValue: 5,
      countingMethod: 'stored',
      computedDue: '2027-07-09',
      currentDue: '2027-07-09',
      source: 'pack_rule',
      status: 'lapsed',
      applicationId,
      caseKind: 'application',
      caseId: applicationId,
    } as const
    const [clock] = await handle.db.insert(clocks).values(lapsed).returning({ id: clocks.id })
    await handle.db.insert(operationOfLawOutcomes).values({
      applicationId,
      ruleKey: 'nh.rtk.response',
      ruleVersion: 1,
      trigger: 'automatic',
      result: 'refused',
      dueOn: '2027-07-09',
      firedOn: '2027-07-10',
    })
    const responded = await requestReceived('2027-07-01')
    await handle.db
      .update(rtkRequests)
      .set({ status: 'responded', openDueOn: null })
      .where(eq(rtkRequests.id, responded))
    const open = await requestReceived('2027-07-01')
    const before = await loadTownCalendar(handle.db, signal)
    await closureRow({ closedOn: '2027-07-06', removedOn: null })
    const closedOn = '2027-07-06' as CivilDate
    await handle.db.transaction(async (tx) => {
      const calendar = await loadTownCalendar(tx, signal)
      await moveOpenClocks(
        tx,
        systemActor,
        { before, after: calendar },
        '2027-07-15' as CivilDate,
        signal,
        closedOn,
      )
      await moveOpenSubjectDues(tx, systemActor, calendar, signal, closedOn)
    })
    const [after] = await handle.db
      .select()
      .from(clocks)
      .where(eq(clocks.id, clock?.id ?? ''))
    expect(after?.currentDue).toBe('2027-07-09')
    expect(await requestDue(responded)).toEqual({ responseDue: '2027-07-09', openDueOn: null })
    expect(await requestDue(open)).toEqual({ responseDue: '2027-07-12', openDueOn: '2027-07-12' })
    const [refusal] = await handle.db.select().from(operationOfLawOutcomes)
    expect(refusal?.dueOn).toBe('2027-07-09')
  })
})
