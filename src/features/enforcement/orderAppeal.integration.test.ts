import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appeals, caseLinks, enforcementAppeals, violationNotices } from '@/db/schema'
import {
  certifyImminentPeril,
  recordEnforcementAppeal,
  resolveEnforcementAppeal,
} from '@/features/enforcement/appeals'
import { markFindingCorrected } from '@/features/enforcement/findingChanges'
import { stayFor } from '@/features/enforcement/stay'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import type { ObjectStore } from '@/features/storage/objectStore'
import { makeTestDb, type TestDb } from '@/test/db'
import { at } from '@/test/enforcementCaseFixtures'
import {
  type EnforcementWorld,
  type IssuedOrder,
  issuedOrder,
  must,
  setupEnforcementWorld,
} from '@/test/enforcementFixtures'
import { completeService, makeStepper } from '@/test/enforcementServiceFixtures'
import { makeTestStore } from '@/test/objectStore'
import { orderRowOf } from '@/test/orderFixtures'
import { postAction } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const { appealAction } = await import('@/app/(staff)/staff/enforcement/appealActions')
const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let store: ObjectStore
let world: EnforcementWorld
let order: IssuedOrder

beforeEach(async () => {
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  world = await setupEnforcementWorld(handle.db)
  order = await issuedOrder(handle.db, store, world)
})
afterEach(async () => {
  await handle.drop()
})

const orderCase = () => ({ kind: 'enforcement_order' as const, id: order.orderId })

async function appealOn(targetKind: 'order' | 'notice', targetId: string, filedOn: string) {
  return must(
    await recordEnforcementAppeal(
      handle.db,
      world.staff,
      { caseId: order.caseId, targetKind, targetId, filedOn, appellantName: 'Pat Doe' },
      signal,
      at(filedOn),
    ),
    'appeal',
  )
}

async function appealCaseOf(sideId: string) {
  const [side] = await handle.db
    .select({ appealId: enforcementAppeals.appealId })
    .from(enforcementAppeals)
    .where(eq(enforcementAppeals.id, sideId))
  const [row] = await handle.db
    .select()
    .from(appeals)
    .where(eq(appeals.id, side?.appealId ?? '00000000-0000-0000-0000-000000000000'))
  return row
}

async function parentMoveOf(appealId: string) {
  const [link] = await handle.db
    .select({
      moveId: caseLinks.targetTransitionId,
      toKind: caseLinks.toKind,
      toId: caseLinks.toId,
    })
    .from(caseLinks)
    .where(and(eq(caseLinks.fromKind, 'appeal'), eq(caseLinks.fromId, appealId)))
  if (link === undefined) return undefined
  const moves = await caseTransitionsFor(handle.db, { kind: link.toKind, id: link.toId })
  return moves.find((m) => m.id === link.moveId)
}

async function filedAndMoved() {
  await completeService(handle.db, store, world, order, '2027-03-01')
  const step = makeStepper(handle.db, store, world, order, at('2027-07-20'))
  must(await step('filed_with_clerk', '2027-03-10'), 'file')
  return step
}

describe('order and notice appeals as appeal cases', () => {
  it('opens the appeal as an appeal case on the order issue, through the appeal form', async () => {
    expect(
      await postAction(
        handle.db,
        world.staff,
        appealAction,
        {
          caseId: order.caseId,
          target: `order:${order.orderId}`,
          filedOn: '2027-03-05',
          appellantName: 'Pat Doe',
        },
        at('2027-03-05'),
      ),
    ).toMatchObject({ ok: true })
    const [side] = await handle.db
      .select({ id: enforcementAppeals.id })
      .from(enforcementAppeals)
      .where(eq(enforcementAppeals.targetId, order.orderId))
    const appeal = await appealCaseOf(side?.id ?? '')
    expect(appeal).toMatchObject({
      lifecycleKey: 'nh.order_appeal',
      state: 'filed',
      applicationId: null,
    })
    expect(await parentMoveOf(appeal?.id ?? '')).toMatchObject({ transitionKey: 'issue_order' })
  })

  it('allows a judgment but refuses a motion while stayed', async () => {
    const step = await filedAndMoved()
    must(await step('motion_to_enforce', '2027-03-23'), 'motion')
    await appealOn('order', order.orderId, '2027-03-25')
    expect(await step('motion_to_enforce', '2027-04-15')).toMatchObject({
      ok: false,
      error: 'stayed',
    })
    must(await step('judgment', '2027-04-15', { judgmentOutcome: 'affirmed' }), 'judgment')
    expect(await orderRowOf(handle.db, orderCase())).toMatchObject({ state: 'judgment' })
  })

  it('lifts the stay for a motion once peril is certified', async () => {
    const step = await filedAndMoved()
    const { appealId } = await appealOn('order', order.orderId, '2027-03-12')
    must(
      await certifyImminentPeril(
        handle.db,
        world.staff,
        {
          appealId,
          categories: ['safety'],
          statement: 'The wall may fall.',
          certifiedOn: '2027-04-01',
        },
        signal,
      ),
      'peril',
    )
    expect(await step('motion_to_enforce', '2027-04-02')).toMatchObject({ ok: true })
  })

  it('annuls the order when the appeal annuls it', async () => {
    const { appealId } = await appealOn('order', order.orderId, '2027-03-05')
    must(
      await resolveEnforcementAppeal(
        handle.db,
        world.staff,
        { appealId, outcome: 'annulled', resolvedOn: '2027-04-20' },
        signal,
        at('2027-04-20'),
      ),
      'resolve',
    )
    expect(await orderRowOf(handle.db, orderCase())).toMatchObject({ state: 'annulled' })
    expect(await appealCaseOf(appealId)).toMatchObject({ state: 'annulled' })
    expect(await stayFor(handle.db, order.caseId, d('2027-04-21'), signal)).toMatchObject({
      stayed: false,
    })
  })

  it('annuls an order already complied with', async () => {
    const { appealId } = await appealOn('order', order.orderId, '2027-03-05')
    must(
      await markFindingCorrected(
        handle.db,
        world.staff,
        { findingId: order.findingId, correctedOn: '2027-03-20', note: '' },
        signal,
      ),
      'correct',
    )
    expect(await orderRowOf(handle.db, orderCase())).toMatchObject({ state: 'complied' })
    must(
      await resolveEnforcementAppeal(
        handle.db,
        world.staff,
        { appealId, outcome: 'annulled', resolvedOn: '2027-04-20' },
        signal,
        at('2027-04-20'),
      ),
      'resolve',
    )
    expect(await orderRowOf(handle.db, orderCase())).toMatchObject({ state: 'annulled' })
  })

  it('opens a notice appeal on the case notice move', async () => {
    const [notice] = await handle.db
      .select({ id: violationNotices.id })
      .from(violationNotices)
      .where(eq(violationNotices.caseId, order.caseId))
    const { appealId } = await appealOn('notice', notice?.id ?? '', '2027-03-01')
    expect(await appealCaseOf(appealId)).toMatchObject({ lifecycleKey: 'nh.notice_appeal' })
    expect(await parentMoveOf((await appealCaseOf(appealId))?.id ?? '')).toMatchObject({
      transitionKey: 'send_notice',
    })
  })
})
