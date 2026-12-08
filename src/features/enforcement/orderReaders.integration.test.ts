import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { enforcementOrders } from '@/db/schema'
import { markFindingCorrected } from '@/features/enforcement/findingChanges'
import { findingUses } from '@/features/enforcement/findingUses'
import { orderHeading } from '@/features/enforcement/orderLifecycle'
import type { ObjectStore } from '@/features/storage/objectStore'
import { ENFORCEMENT_ORDER_SOURCE } from '@/features/templates/preview/orderSources'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  type EnforcementWorld,
  type IssuedOrder,
  issuedOrder,
  must,
  setupEnforcementWorld,
} from '@/test/enforcementFixtures'
import { completeService, judgmentFor } from '@/test/enforcementServiceFixtures'
import { makeTestStore } from '@/test/objectStore'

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

async function readersOf(order: IssuedOrder) {
  const [row] = await handle.db
    .select()
    .from(enforcementOrders)
    .where(eq(enforcementOrders.id, order.orderId))
  if (row === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no order')
  const samples = await ENFORCEMENT_ORDER_SOURCE.samples({
    db: handle.db,
    signal,
    actor: world.staff,
  })
  const word = samples.find((s) => s.id === order.orderId)?.label.split('(')[1]
  const uses = findingUses({ notices: [], orders: [{ row }] }).get(order.findingId)
  return { heading: orderHeading(row).slice(row.number.length), word, uses: uses?.[0]?.slice(0, 9) }
}

describe('readers of an order state', () => {
  it('reads a draft order', async () => {
    const order = await issuedOrder(handle.db, store, world, { skipDesignation: true })
    expect(await readersOf(order)).toEqual({
      heading: ', Draft',
      word: 'draft)',
      uses: 'In draft ',
    })
  })

  it('reads an issued order', async () => {
    const order = await issuedOrder(handle.db, store, world)
    expect(await readersOf(order)).toEqual({
      heading: ', Issued, not yet served',
      word: 'issued)',
      uses: 'In order ',
    })
  })

  it('reads a served order', async () => {
    const order = await issuedOrder(handle.db, store, world)
    await completeService(handle.db, store, world, order, '2027-03-01')
    expect(await readersOf(order)).toEqual({
      heading: ', Served',
      word: 'served)',
      uses: 'In order ',
    })
  })

  it('reads an order after judgment', async () => {
    const order = await issuedOrder(handle.db, store, world)
    await judgmentFor(handle.db, store, world, order)
    expect(await readersOf(order)).toEqual({
      heading: ', Judgment entered',
      word: 'judgment)',
      uses: 'In order ',
    })
  })

  it('reads a complied order', async () => {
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
    expect(await readersOf(order)).toEqual({
      heading: ', Complied with',
      word: 'complied)',
      uses: 'In order ',
    })
  })
})
