import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appeals, enforcementAppeals } from '@/db/schema'
import { appealStatusOf } from '@/features/appeals/appealStatus'
import { recordEnforcementAppeal, resolveEnforcementAppeal } from '@/features/enforcement/appeals'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { at } from '@/test/enforcementCaseFixtures'
import { must, setupEnforcementWorld } from '@/test/enforcementFixtures'
import { makeTestStore } from '@/test/objectStore'
import { issuedXxOrder, movesOf, noticedCase, orderRowOf } from '@/test/orderFixtures'
import { XX_PACK } from '@/test/packs/xx'

const signal = new AbortController().signal
let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(XX_PACK)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('an xx order appeal', () => {
  it('annuls the order through the appeal case', async () => {
    const officer = (await setupEnforcementWorld(handle.db)).staff
    const world = { db: handle.db, store: (await makeTestStore()).store, officer }
    const found = await noticedCase(world, '2027-02-20')
    const order = await issuedXxOrder(world, found, '2027-02-26')
    const { appealId } = must(
      await recordEnforcementAppeal(
        handle.db,
        officer,
        {
          caseId: found.ref.id,
          targetKind: 'order',
          targetId: order.id,
          filedOn: '2027-03-05',
          appellantName: 'Pat Doe',
        },
        signal,
        at('2027-03-05'),
      ),
      'appeal',
    )
    const [side] = await handle.db
      .select({ appealCase: enforcementAppeals.appealId })
      .from(enforcementAppeals)
      .where(eq(enforcementAppeals.id, appealId))
    const appealCase = side?.appealCase ?? ''
    must(
      await resolveEnforcementAppeal(
        handle.db,
        officer,
        { appealId, outcome: 'annulled', resolvedOn: '2027-04-20' },
        signal,
        at('2027-04-20'),
      ),
      'resolve',
    )
    const [appealRow] = await handle.db.select().from(appeals).where(eq(appeals.id, appealCase))
    expect(appealRow).toMatchObject({ lifecycleKey: 'xx.order_appeal', state: 'annulled' })
    expect(await appealStatusOf(handle.db, appealCase)).toMatchObject({
      resolvedOn: '2027-04-20',
      outcome: 'annulled',
    })
    expect(await orderRowOf(handle.db, order)).toMatchObject({ state: 'annulled' })
    expect((await movesOf(handle.db, order)).at(-1)).toMatchObject({ transitionKey: 'annul' })
  })
})
