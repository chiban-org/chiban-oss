import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appeals, enforcementAppeals } from '@/db/schema'
import { recordEnforcementAppeal } from '@/features/enforcement/appeals'
import { setActivePackForTest } from '@/features/packs/registry'
import type { AppealRoute, PackRule, StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { at } from '@/test/enforcementCaseFixtures'
import { must, setupEnforcementWorld } from '@/test/enforcementFixtures'
import { makeTestStore } from '@/test/objectStore'
import {
  type CaseWithFinding,
  issuedXxOrder,
  noticedCase,
  type OrderWorld,
} from '@/test/orderFixtures'
import { XX_PACK } from '@/test/packs/xx'
import { XX_APPEAL_CASES, XX_REHEARING_WINDOW } from '@/test/packs/xx/appealLifecycles'
import { XX_ORDER_APPEAL_ROUTES } from '@/test/packs/xx/orderAppealLifecycle'

const signal = new AbortController().signal
const [ORDER, NOTICE] = XX_ORDER_APPEAL_ROUTES as [AppealRoute, AppealRoute]
const WINDOW = XX_APPEAL_CASES.manifest.rules.find((r) => r.key === XX_REHEARING_WINDOW) as PackRule

let handle: TestDb
let world: OrderWorld

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(XX_PACK)
  const officer = (await setupEnforcementWorld(handle.db)).staff
  world = { db: handle.db, store: (await makeTestStore()).store, officer }
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function withRoutes(routes: AppealRoute[]): StatePack {
  return {
    ...XX_PACK,
    manifest: { ...XX_PACK.manifest, rules: [...XX_PACK.manifest.rules, WINDOW] },
    appealRoutes: routes,
  }
}

async function appealOf(
  found: CaseWithFinding,
  target: { kind: 'order' | 'notice'; id: string },
  filedOn: string,
) {
  return await recordEnforcementAppeal(
    handle.db,
    world.officer,
    {
      caseId: found.ref.id,
      targetKind: target.kind,
      targetId: target.id,
      filedOn,
      appellantName: 'Pat Doe',
    },
    signal,
    at(filedOn),
  )
}

async function routeKeyOf(sideId: string): Promise<string | null | undefined> {
  const [row] = await handle.db
    .select({ routeKey: appeals.routeKey })
    .from(enforcementAppeals)
    .innerJoin(appeals, eq(appeals.id, enforcementAppeals.appealId))
    .where(eq(enforcementAppeals.id, sideId))
  return row?.routeKey
}

async function noticeIdOf(found: CaseWithFinding): Promise<string> {
  const { violationNotices } = await import('@/db/schema')
  const [row] = await handle.db
    .select({ id: violationNotices.id })
    .from(violationNotices)
    .where(eq(violationNotices.caseId, found.ref.id))
  return row?.id ?? ''
}

describe('the route an enforcement appeal opens on', () => {
  it('takes the order route whose parent lifecycles name the order', async () => {
    const twin = { ...ORDER, key: 'xx.twin_order_appeal', parentLifecycles: ['xx.order'] }
    setActivePackForTest(
      withRoutes([{ ...ORDER, parentLifecycles: ['xx.enforcement'] }, twin, NOTICE]),
    )
    const found = await noticedCase(world, '2027-02-20')
    const order = await issuedXxOrder(world, found, '2027-02-26')
    const { appealId } = must(
      await appealOf(found, { kind: 'order', id: order.id }, '2027-03-05'),
      'appeal',
    )
    expect(await routeKeyOf(appealId)).toBe('xx.twin_order_appeal')
  })

  it('takes the notice route whose finding kinds cover the notice', async () => {
    const twin = {
      ...NOTICE,
      key: 'xx.twin_notice_appeal',
      findingKinds: ['zoning_ordinance' as const],
    }
    setActivePackForTest(withRoutes([ORDER, NOTICE, twin]))
    const found = await noticedCase(world, '2027-02-20')
    const notice = await noticeIdOf(found)
    const { appealId } = must(
      await appealOf(found, { kind: 'notice', id: notice }, '2027-03-05'),
      'appeal',
    )
    expect(await routeKeyOf(appealId)).toBe('xx.twin_notice_appeal')
  })

  it('refuses an order appeal filed after the route window', async () => {
    setActivePackForTest(withRoutes([{ ...ORDER, windowRuleKey: XX_REHEARING_WINDOW }, NOTICE]))
    const found = await noticedCase(world, '2027-02-20')
    const order = await issuedXxOrder(world, found, '2027-02-26')
    expect(await appealOf(found, { kind: 'order', id: order.id }, '2027-03-30')).toEqual({
      ok: false,
      error: 'filed_late',
    })
    expect(await appealOf(found, { kind: 'order', id: order.id }, '2027-03-29')).toMatchObject({
      ok: true,
    })
  })
})
