import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { orderCourtSteps } from '@/db/schema'
import { recordEnforcementAppeal, resolveEnforcementAppeal } from '@/features/enforcement/appeals'
import { sendViolationNotice } from '@/features/enforcement/notices'
import { discardDraftOrder } from '@/features/enforcement/orders'
import { stayFor } from '@/features/enforcement/stay'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import type { ObjectStore } from '@/features/storage/objectStore'
import { closureLockFirst } from '@/test/caseLockRace'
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
import { runWhileCaseLocked, skipLockedRows } from '@/test/lockOrder'
import { makeTestStore } from '@/test/objectStore'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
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

const caseRef = () => ({ kind: 'enforcement_case' as const, id: order.caseId })
const orderRef = () => ({ kind: 'enforcement_order' as const, id: order.orderId })

async function appealed(filedOn: string) {
  return must(
    await recordEnforcementAppeal(
      handle.db,
      world.staff,
      {
        caseId: order.caseId,
        targetKind: 'order',
        targetId: order.orderId,
        filedOn,
        appellantName: 'Pat Doe',
      },
      signal,
      at(filedOn),
    ),
    'appeal',
  )
}

function resolve(
  appealId: string,
  outcome: 'upheld' | 'withdrawn' | 'annulled',
  on: string,
  as = world.staff,
) {
  return resolveEnforcementAppeal(
    handle.db,
    as,
    { appealId, outcome, resolvedOn: on },
    signal,
    at(on),
  )
}

describe('order entry points against the office closure lock', () => {
  it('waits for a closure edit before it records an appeal', async () => {
    const race = await closureLockFirst(handle.db, orderRef(), async () => {
      const filed = await recordEnforcementAppeal(
        handle.db,
        world.staff,
        {
          caseId: order.caseId,
          targetKind: 'order',
          targetId: order.orderId,
          filedOn: '2027-03-05',
          appellantName: 'Pat Doe',
        },
        signal,
        at('2027-03-05'),
      )
      return filed.ok ? filed : { ok: false, error: filed.error }
    })
    expect(race.result).toMatchObject({ ok: true })
    expect({ waited: race.waited, free: race.free }).toEqual({ waited: 'blocked', free: true })
  })

  it('waits for a closure edit before it resolves an appeal', async () => {
    const { appealId } = await appealed('2027-03-05')
    const race = await closureLockFirst(handle.db, caseRef(), () =>
      resolve(appealId, 'upheld', '2027-04-20'),
    )
    expect(race.result).toMatchObject({ ok: true })
    expect({ waited: race.waited, free: race.free }).toEqual({ waited: 'blocked', free: true })
  })

  it('waits for a closure edit before it sends a notice', async () => {
    const race = await closureLockFirst(handle.db, caseRef(), async () => {
      const sent = await sendViolationNotice(
        handle.db,
        store,
        world.staff,
        {
          caseId: order.caseId,
          findingIds: [order.findingId],
          sentOn: '2027-03-01',
          method: 'in_hand',
        },
        signal,
        at('2027-03-01'),
      )
      return sent.ok ? sent : { ok: false, error: sent.error }
    })
    expect(race.result).toMatchObject({ ok: true })
    expect({ waited: race.waited, free: race.free }).toEqual({ waited: 'blocked', free: true })
  })

  it('waits for a closure edit before it discards a draft', async () => {
    const draft = await issuedOrder(handle.db, store, world, { skipDesignation: true })
    const ref = { kind: 'enforcement_order' as const, id: draft.orderId }
    const race = await closureLockFirst(handle.db, ref, () =>
      discardDraftOrder(
        handle.db,
        world.staff,
        { orderId: draft.orderId, expectedRowVersion: 1 },
        signal,
        at('2027-02-27'),
      ),
    )
    expect(race.result).toMatchObject({ ok: true })
    expect({ waited: race.waited, free: race.free }).toEqual({ waited: 'blocked', free: true })
  })
})

describe('court steps and appeal decisions', () => {
  it('locks the case before the order when it records a court step, and links the step to its move', async () => {
    await completeService(handle.db, store, world, order, '2027-03-01')
    const step = makeStepper(handle.db, store, world, order, at('2027-07-20'))
    const outcome = await runWhileCaseLocked(
      handle.db,
      caseRef(),
      () => step('filed_with_clerk', '2027-03-10'),
      (tx) => skipLockedRows(tx, orderRef()),
    )
    expect(outcome).toMatchObject({ finishedWhileLocked: false, rowFreeToHolder: true })
    expect(outcome.result).toMatchObject({ ok: true })
    const [row] = await handle.db
      .select({ moveId: orderCourtSteps.caseTransitionId })
      .from(orderCourtSteps)
      .where(eq(orderCourtSteps.orderId, order.orderId))
    const moves = await caseTransitionsFor(handle.db, orderRef())
    expect(moves.find((m) => m.id === row?.moveId)).toMatchObject({ transitionKey: 'court_filing' })
  })

  it('ends the stay on the day an upheld appeal is decided, after a later court step', async () => {
    await completeService(handle.db, store, world, order, '2027-03-01')
    const step = makeStepper(handle.db, store, world, order, at('2027-07-20'))
    must(await step('filed_with_clerk', '2027-03-10'), 'file')
    must(await step('motion_to_enforce', '2027-03-23'), 'motion')
    const { appealId } = await appealed('2027-03-25')
    must(await step('judgment', '2027-05-03', { judgmentOutcome: 'affirmed' }), 'judgment')
    must(await resolve(appealId, 'upheld', '2027-04-20'), 'resolve')
    expect(await stayFor(handle.db, order.caseId, '2027-04-21' as CivilDate, signal)).toMatchObject(
      { stayed: false },
    )
  })

  it('refuses an inspector withdrawing an appeal case as forbidden, without a server error', async () => {
    const { appealId } = await appealed('2027-03-05')
    expect(await resolve(appealId, 'withdrawn', '2027-03-20', world.inspector)).toMatchObject({
      ok: false,
      error: 'forbidden',
    })
  })
})
