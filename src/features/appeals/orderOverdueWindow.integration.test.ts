import { and, desc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks } from '@/db/schema'
import { openAppeal } from '@/features/appeals/openAppeal'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { markOverdue } from '@/jobs/clocksDaily'
import { unwrap } from '@/test/appealCaseSteps'
import { makeTestDb, type TestDb } from '@/test/db'
import { at } from '@/test/enforcementCaseFixtures'
import { setupEnforcementWorld } from '@/test/enforcementFixtures'
import { makeTestStore } from '@/test/objectStore'
import { issuedXxOrder, noticedCase } from '@/test/orderFixtures'
import {
  XX_ORDER_FAILURE_ROUTE,
  XX_ORDER_FAILURE_WINDOW,
  XX_ORDER_OVERDUE_ROUTE,
  XX_ORDER_REVIEW,
} from '@/test/packs/xx/orderOverdueRoute'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let order: CaseRef
let officer: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(XX_ORDER_OVERDUE_ROUTE)
  officer = (await setupEnforcementWorld(handle.db)).staff
  const world = { db: handle.db, store: (await makeTestStore()).store, officer }
  order = await issuedXxOrder(world, await noticedCase(world, '2027-02-20'), '2027-02-26')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function clockOn(ruleKey: string) {
  const [row] = await handle.db
    .select()
    .from(clocks)
    .where(
      and(
        eq(clocks.caseKind, order.kind),
        eq(clocks.caseId, order.id),
        eq(clocks.ruleKey, ruleKey),
      ),
    )
    .orderBy(desc(clocks.createdAt))
  return row
}

describe('an appeal for failure to act on an enforcement order', () => {
  it('marks the filing window on the order met by the filing', async () => {
    expect(await clockOn(XX_ORDER_REVIEW)).toMatchObject({ status: 'running' })
    const filedOn = '2027-03-15'
    unwrap(
      await handle.db.transaction(async (tx) => {
        await markOverdue(tx, d(filedOn))
        return await openAppeal(
          tx,
          officer,
          {
            routeKey: XX_ORDER_FAILURE_ROUTE.key,
            parent: { case: order, overdueClock: XX_ORDER_REVIEW },
            filedOn: d(filedOn),
            appellantName: 'Pat Doe',
          },
          signal,
          at(filedOn),
        )
      }),
    )
    expect(await clockOn(XX_ORDER_FAILURE_WINDOW)).toMatchObject({
      status: 'met',
      metOn: filedOn,
    })
  })
})
