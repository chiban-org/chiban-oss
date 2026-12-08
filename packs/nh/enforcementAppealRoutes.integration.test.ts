import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appeals, enforcementAppeals, violationNotices } from '@/db/schema'
import { recordEnforcementAppeal } from '@/features/enforcement/appeals'
import { loadCaseDetail } from '@/features/enforcement/caseDetail'
import { EVERY_CASE_ABILITY } from '@/features/enforcement/caseNextStep'
import { stayBanner, stayFor } from '@/features/enforcement/stay'
import { actorLabel, planCaseWork } from '@/features/enforcement/workPlan'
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
import { makeTestStore } from '@/test/objectStore'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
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

async function appeal(order: IssuedOrder, target: 'order' | 'notice', filedOn: string) {
  const [notice] = await handle.db
    .select({ id: violationNotices.id })
    .from(violationNotices)
    .where(eq(violationNotices.caseId, order.caseId))
  const targetId = target === 'order' ? order.orderId : (notice?.id ?? '')
  return await recordEnforcementAppeal(
    handle.db,
    world.staff,
    { caseId: order.caseId, targetKind: target, targetId, filedOn, appellantName: 'Pat Doe' },
    signal,
    at(filedOn),
  )
}

async function appealCaseOf(sideId: string) {
  const [row] = await handle.db
    .select({ routeKey: appeals.routeKey, lifecycleKey: appeals.lifecycleKey })
    .from(enforcementAppeals)
    .innerJoin(appeals, eq(appeals.id, enforcementAppeals.appealId))
    .where(eq(enforcementAppeals.id, sideId))
  return row
}

describe('a New Hampshire building code order appeal', () => {
  it('opens on the building code route and cites RSA 155-A:3-d XXV for the stay', async () => {
    const order = await issuedOrder(handle.db, store, world, { provisionKind: 'building_code' })
    const { appealId } = must(await appeal(order, 'order', '2027-03-05'), 'appeal')
    expect(await appealCaseOf(appealId)).toEqual({
      routeKey: 'nh.building_order_appeal',
      lifecycleKey: 'nh.building_order_appeal',
    })
    const stay = await stayFor(handle.db, order.caseId, '2027-03-06' as CivilDate, signal)
    expect(stayBanner(stay, '2027-03-05' as CivilDate, null)).toBe(
      'Enforcement stayed by appeal to the building code board of appeals filed March 5, 2027 (RSA 155-A:3-d XXV).',
    )
  })

  it('shows the RSA 155-A:3-d XXV stay on the case page', async () => {
    const order = await issuedOrder(handle.db, store, world, { provisionKind: 'building_code' })
    must(await appeal(order, 'order', '2027-03-05'), 'appeal')
    const detail = must(
      await loadCaseDetail(handle.db, world.staff, order.caseId, '2027-03-06' as CivilDate, signal),
      'detail',
    )
    expect(detail.banner).toBe(
      'Enforcement stayed by appeal to the building code board of appeals filed March 5, 2027 (RSA 155-A:3-d XXV).',
    )
  })

  it('waits on the building code board of appeals in the work plan', async () => {
    const order = await issuedOrder(handle.db, store, world, { provisionKind: 'building_code' })
    must(await appeal(order, 'order', '2027-03-05'), 'appeal')
    const detail = must(
      await loadCaseDetail(handle.db, world.staff, order.caseId, '2027-03-06' as CivilDate, signal),
      'detail',
    )
    const now = planCaseWork(detail, { abilities: EVERY_CASE_ABILITY, responsible: null }).now
    expect(now?.task).toBe('Wait for the building code board of appeals decision')
    expect(now === null ? null : actorLabel(now, null)).toBe('Building code board of appeals')
  })

  it('opens a notice appeal with only building code findings on the building code route', async () => {
    const order = await issuedOrder(handle.db, store, world, { provisionKind: 'building_code' })
    const { appealId } = must(await appeal(order, 'notice', '2027-03-05'), 'appeal')
    expect(await appealCaseOf(appealId)).toMatchObject({ routeKey: 'nh.building_notice_appeal' })
  })

  it('takes no filing window from RSA 676:5 I', async () => {
    const order = await issuedOrder(handle.db, store, world, { provisionKind: 'building_code' })
    expect(await appeal(order, 'order', '2027-04-15')).toMatchObject({ ok: true })
  })
})

describe('a New Hampshire zoning order appeal', () => {
  it('stays on RSA 676:5 I and its ZBA stay', async () => {
    const order = await issuedOrder(handle.db, store, world)
    const { appealId } = must(await appeal(order, 'order', '2027-03-05'), 'appeal')
    expect(await appealCaseOf(appealId)).toMatchObject({ routeKey: 'nh.order_appeal' })
    const stay = await stayFor(handle.db, order.caseId, '2027-03-06' as CivilDate, signal)
    expect(stayBanner(stay, '2027-03-05' as CivilDate, null)).toBe(
      'Enforcement stayed by appeal to the ZBA filed March 5, 2027 (RSA 676:6).',
    )
  })

  it.each([
    ['order', '2027-03-29', '2027-03-30'],
    ['notice', '2027-03-29', '2027-03-30'],
  ] as const)('refuses a %s appeal filed after the 30 days of RSA 676:5 I', async (target, last, late) => {
    const order = await issuedOrder(handle.db, store, world)
    expect(await appeal(order, target, late)).toEqual({ ok: false, error: 'filed_late' })
    expect(await appeal(order, target, last)).toMatchObject({ ok: true })
  })
})
