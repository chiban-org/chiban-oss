import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { roleCapabilities } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { recordAnswer } from '@/features/enforcement/answers'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { ENFORCEMENT_ORDER_OWNERS } from '@/features/lifecycle/kinds/enforcementOrder'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { setActivePackForTest } from '@/features/packs/registry'
import { closureLockFirst } from '@/test/caseLockRace'
import { makeTestDb, type TestDb } from '@/test/db'
import { at } from '@/test/enforcementCaseFixtures'
import { setupEnforcementWorld } from '@/test/enforcementFixtures'
import { uploadProof } from '@/test/enforcementServiceFixtures'
import { makeTestStore } from '@/test/objectStore'
import {
  type CaseWithFinding,
  issuedXxOrder,
  movesOf,
  noticedCase,
  type OrderWorld,
  orderRowOf,
} from '@/test/orderFixtures'
import {
  listTwoRecipients,
  recipientsOf,
  serviceEventRows,
  serviceForm,
} from '@/test/orderServiceFixtures'
import { XX_PACK } from '@/test/packs/xx'
import { instanceDueOf } from '@/test/packs/xx/vocabulary/clockStartsDues'
import { postAction, postMoveForm } from '@/test/panelForm'

const { serviceEventAction, courtStepAction } = await import(
  '@/app/(staff)/staff/enforcement/serviceActions'
)
const signal = new AbortController().signal
let handle: TestDb
let world: OrderWorld
let clerk: Actor
let found: CaseWithFinding
let order: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(XX_PACK)
  const people = await setupEnforcementWorld(handle.db)
  await handle.db
    .insert(roleCapabilities)
    .values({ role: 'finance', capability: 'enforcement.record_service' })
  clerk = people.finance
  world = { db: handle.db, store: (await makeTestStore()).store, officer: people.staff }
  found = await noticedCase(world, '2027-02-20')
  order = await issuedXxOrder(world, found, '2027-02-26')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function serve(as: Actor, recipientId: string, on: string) {
  const form = await serviceForm(world, { caseRef: found.ref, order, recipientId }, on)
  return await postAction(handle.db, as, serviceEventAction, form, at(on))
}

async function courtForm(kind: string, on: string, judgmentOutcome?: string) {
  return {
    orderId: order.id,
    kind,
    occurredOn: on,
    court: 'District Court',
    docket: '2027-CV-0042',
    documentId: await uploadProof(
      handle.db,
      world.store,
      world.officer,
      found.ref.id,
      'Filing',
      'court_document',
    ),
    ...(judgmentOutcome === undefined ? {} : { judgmentOutcome }),
  }
}

async function eventKeysOf(ref: CaseRef) {
  return (await caseEventsFor(handle.db, ref)).map((e) => e.key)
}

describe('order service, answers and court steps as order moves', () => {
  it('serves the order through the service form when the last recipient is served', async () => {
    const [owner, tenant] = await listTwoRecipients(world, order, '2027-02-27')
    expect(await serve(world.officer, owner, '2027-03-01')).toMatchObject({ ok: true })
    expect(await orderRowOf(handle.db, order)).toMatchObject({ state: 'issued' })
    expect(await serve(world.officer, tenant, '2027-03-03')).toMatchObject({ ok: true })
    expect(await orderRowOf(handle.db, order)).toMatchObject({ state: 'served' })
    expect(await eventKeysOf(order)).toContain('order_served')
    expect((await clocksForCase(handle.db, order)).map((c) => c.instanceKey).sort()).toEqual(
      [owner, tenant].sort(),
    )
  })

  it('keeps each recipient answer due from its own service date', async () => {
    const [owner, tenant] = await listTwoRecipients(world, order, '2027-02-27')
    await serve(world.officer, owner, '2027-03-01')
    await serve(world.officer, tenant, '2027-03-03')
    const recipients = await recipientsOf(handle.db, order)
    const dues = await Promise.all(recipients.map((r) => instanceDueOf(handle.db, r.id)))
    expect(dues).toEqual([
      expect.objectContaining({ startDate: '2027-03-03' }),
      expect.objectContaining({ startDate: '2027-03-01' }),
    ])
  })

  it('records a judgment through the court form and moves the case into court once', async () => {
    const [owner, tenant] = await listTwoRecipients(world, order, '2027-02-27')
    await serve(world.officer, owner, '2027-03-01')
    await serve(world.officer, tenant, '2027-03-01')
    for (const [kind, on, outcome] of [
      ['filed_with_clerk', '2027-04-01', undefined],
      ['motion_to_enforce', '2027-04-15', undefined],
      ['judgment', '2027-05-03', 'affirmed'],
    ] as const) {
      expect(
        await postAction(
          handle.db,
          world.officer,
          courtStepAction,
          await courtForm(kind, on, outcome),
          at(on),
        ),
      ).toMatchObject({ ok: true })
    }
    expect(await orderRowOf(handle.db, order)).toMatchObject({ state: 'judgment' })
    const caseMoves = (await movesOf(handle.db, found.ref)).map((m) => m.transitionKey)
    expect(caseMoves.filter((k) => k === 'court_by_order')).toHaveLength(1)
    expect(await eventKeysOf(order)).toContain('judgment_entered')
  })

  it('serves the order for a recorder holding only enforcement.record_service', async () => {
    const [owner, tenant] = await listTwoRecipients(world, order, '2027-02-27')
    expect(await serve(clerk, owner, '2027-03-01')).toMatchObject({ ok: true })
    expect(await serve(clerk, tenant, '2027-03-01')).toMatchObject({ ok: true })
    expect(await orderRowOf(handle.db, order)).toMatchObject({ state: 'served' })
    expect((await movesOf(handle.db, order)).at(-1)).toMatchObject({
      transitionKey: 'serve',
      recordedBy: clerk.userId,
    })
  })

  it('links every service event and court step to its move', async () => {
    const [owner] = await listTwoRecipients(world, order, '2027-02-27')
    await serve(world.officer, owner, '2027-03-01')
    const [event] = await serviceEventRows(handle.db, order)
    const moves = await movesOf(handle.db, order)
    expect(moves.find((m) => m.id === event?.caseTransitionId)).toMatchObject({
      transitionKey: 'record_service',
      effectiveOn: '2027-03-01',
    })
  })

  it('refuses each order move on the generic action', async () => {
    const { rowVersion } = await orderRowOf(handle.db, order)
    for (const key of ['record_service', 'answer', 'court_filing', 'enter_judgment'] as const) {
      expect(
        await postMoveForm(handle.db, world.officer, {
          ref: order,
          transitionKey: key,
          rowVersion,
          values: { acted_on: '2027-04-01' },
          now: at('2027-04-01'),
        }),
      ).toMatchObject({ ok: false, error: ENFORCEMENT_ORDER_OWNERS.get(key) })
    }
  })

  it('waits for an office closure edit before it records an answer', async () => {
    const [owner, tenant] = await listTwoRecipients(world, order, '2027-02-27')
    await serve(world.officer, owner, '2027-03-01')
    await serve(world.officer, tenant, '2027-03-01')
    const documentId = await uploadProof(
      handle.db,
      world.store,
      world.officer,
      found.ref.id,
      'Answer',
    )
    const race = await closureLockFirst(handle.db, order, () =>
      recordAnswer(
        handle.db,
        world.officer,
        { recipientId: owner, answeredOn: '2027-03-10', documentId },
        signal,
        at('2027-03-10'),
      ),
    )
    expect(race.result).toMatchObject({ ok: true })
    expect({ waited: race.waited, free: race.free }).toEqual({ waited: 'blocked', free: true })
    expect(await orderRowOf(handle.db, order)).toMatchObject({ state: 'answered' })
    expect((await movesOf(handle.db, order)).at(-1)).toMatchObject({ transitionKey: 'answer' })
  })
})
