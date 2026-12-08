import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Actor } from '@/features/auth/actor'
import { markFindingCorrected } from '@/features/enforcement/findingChanges'
import { discardDraftOrder, issueOrder } from '@/features/enforcement/orders'
import { caseStatusOf } from '@/features/lifecycle/caseStatus'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import { closureLockFirst } from '@/test/caseLockRace'
import { makeTestDb, type TestDb } from '@/test/db'
import { at, caseRowOf } from '@/test/enforcementCaseFixtures'
import { setupEnforcementWorld } from '@/test/enforcementFixtures'
import { runWhileCaseLocked, skipLockedRows } from '@/test/lockOrder'
import { makeTestStore } from '@/test/objectStore'
import {
  draftedOrder,
  issuedXxOrder,
  movesOf,
  noticedCase,
  type OrderWorld,
  openedReadyOrder,
  orderRowOf,
} from '@/test/orderFixtures'
import { XX_PACK } from '@/test/packs/xx'
import { postAction, postMoveForm } from '@/test/panelForm'
import { ENFORCEMENT_ORDER_OWNERS } from './enforcementOrder'

const { issueOrderAction } = await import('@/app/(staff)/staff/enforcement/orderActions')
const signal = new AbortController().signal
let handle: TestDb
let world: OrderWorld
let finance: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(XX_PACK)
  const people = await setupEnforcementWorld(handle.db)
  finance = people.finance
  world = { db: handle.db, store: (await makeTestStore()).store, officer: people.staff }
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function issue(orderId: string, issuedOn: string, actor: Actor = world.officer) {
  const { rowVersion } = await orderRowOf(handle.db, { kind: 'enforcement_order', id: orderId })
  return await issueOrder(
    handle.db,
    world.store,
    actor,
    { orderId, issuedOn, expectedRowVersion: rowVersion },
    signal,
    at(issuedOn),
  )
}

describe('the enforcement order hook on xx', () => {
  it('issues an order through the issue action and moves its case in one transaction', async () => {
    const found = await noticedCase(world, '2027-02-20')
    const order = await draftedOrder(world, found)
    const { rowVersion } = await orderRowOf(handle.db, order)
    expect(
      await postAction(
        handle.db,
        world.officer,
        issueOrderAction,
        { orderId: order.id, issuedOn: '2027-02-26', expectedRowVersion: String(rowVersion) },
        at('2027-02-26'),
      ),
    ).toMatchObject({ ok: true })
    expect(await orderRowOf(handle.db, order)).toMatchObject({
      state: 'issued',
      stateCategory: 'active',
      status: 'issued',
      lifecycleKey: 'xx.order',
      issuedOn: '2027-02-26',
    })
    expect(await caseRowOf(handle.db, found.ref)).toMatchObject({ state: 'order_issued' })
    expect(await movesOf(handle.db, order)).toEqual([
      expect.objectContaining({ transitionKey: 'issue_order', effectiveOn: '2027-02-26' }),
    ])
  })

  it('keeps a draft order at pre-filing with the Draft label', async () => {
    const order = await draftedOrder(world, await noticedCase(world, '2027-02-20'))
    const row = await loadCaseRow(handle.db, order)
    expect(row).toMatchObject({ state: 'draft', lifecycleKey: 'xx.order' })
    expect(row === null ? null : caseStatusOf(row).label).toBe('Draft')
  })

  it('issues a second order on a case already under an order', async () => {
    const found = await noticedCase(world, '2027-02-20')
    await issuedXxOrder(world, found, '2027-02-26')
    const second = await draftedOrder(world, found)
    expect(await issue(second.id, '2027-03-05')).toMatchObject({ ok: true })
    expect(await caseRowOf(handle.db, found.ref)).toMatchObject({ state: 'order_issued' })
  })

  it("refuses an issuer without the capability with today's error", async () => {
    const order = await draftedOrder(world, await noticedCase(world, '2027-02-20'))
    expect(await issue(order.id, '2027-02-26', finance)).toMatchObject({ error: 'forbidden' })
  })

  it('discards a draft as withdrawn', async () => {
    const order = await draftedOrder(world, await noticedCase(world, '2027-02-20'))
    const { rowVersion } = await orderRowOf(handle.db, order)
    expect(
      await discardDraftOrder(
        handle.db,
        world.officer,
        { orderId: order.id, expectedRowVersion: rowVersion },
        signal,
        at('2027-02-27'),
      ),
    ).toMatchObject({ ok: true })
    expect(await orderRowOf(handle.db, order)).toMatchObject({
      state: 'withdrawn',
      stateCategory: 'closed_other',
    })
    expect((await movesOf(handle.db, order)).map((m) => m.transitionKey)).toEqual(['discard'])
  })

  it('marks orders complied when every finding settles', async () => {
    const found = await noticedCase(world, '2027-02-20')
    const order = await issuedXxOrder(world, found, '2027-02-26')
    expect(
      await markFindingCorrected(
        handle.db,
        world.officer,
        { findingId: found.findingId, correctedOn: '2027-03-20', note: '' },
        signal,
      ),
    ).toMatchObject({ ok: true })
    expect(await orderRowOf(handle.db, order)).toMatchObject({
      state: 'complied',
      stateCategory: 'closed_approved',
    })
    expect((await movesOf(handle.db, order)).at(-1)).toMatchObject({ transitionKey: 'comply' })
  })

  it('refuses issuing on the generic action', async () => {
    const order = await openedReadyOrder(
      world,
      await noticedCase(world, '2027-02-20'),
      '2027-02-26',
    )
    const { rowVersion } = await orderRowOf(handle.db, order)
    expect(
      await postMoveForm(handle.db, world.officer, {
        ref: order,
        transitionKey: 'issue_order',
        rowVersion,
        values: { acted_on: '2027-02-26' },
        now: at('2027-02-26'),
      }),
    ).toMatchObject({ ok: false, error: ENFORCEMENT_ORDER_OWNERS.get('issue_order') })
  })

  it('waits for an office closure edit before it locks the order', async () => {
    const order = await draftedOrder(world, await noticedCase(world, '2027-02-20'))
    const race = await closureLockFirst(handle.db, order, async () => {
      const issued = await issue(order.id, '2027-02-26')
      return issued.ok ? issued : { ok: false, error: JSON.stringify(issued.error) }
    })
    expect(race.result).toMatchObject({ ok: true })
    expect({ waited: race.waited, free: race.free }).toEqual({ waited: 'blocked', free: true })
  })

  it('locks the case before the order when it issues', async () => {
    const found = await noticedCase(world, '2027-02-20')
    const order = await draftedOrder(world, found)
    const outcome = await runWhileCaseLocked(
      handle.db,
      found.ref,
      () => issue(order.id, '2027-02-26'),
      (tx) => skipLockedRows(tx, order),
    )
    expect(outcome).toMatchObject({ finishedWhileLocked: false, rowFreeToHolder: true })
    expect(outcome.result).toMatchObject({ ok: true })
  })
})
