import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { enforcementOrders } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { draftOrder, issueOrder } from '@/features/enforcement/orders'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { openCase as openRunnerCase } from '@/features/lifecycle/runner/openCase'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import type { ObjectStore } from '@/features/storage/objectStore'
import { at, caseWithFinding } from '@/test/enforcementCaseFixtures'
import { sendFixtureNotice } from '@/test/enforcementNoticeFixture'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

function must<T>(result: { ok: true; value: T } | { ok: false; error: unknown }, what: string): T {
  if (!result.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, `${what} failed: ${JSON.stringify(result.error)}`)
  }
  return result.value
}

export interface OrderWorld {
  db: Db
  store: ObjectStore
  officer: Actor
}

export interface CaseWithFinding {
  ref: CaseRef
  findingId: string
}

export async function noticedCase(world: OrderWorld, day: string): Promise<CaseWithFinding> {
  const found = await caseWithFinding(world.db, world.officer, day)
  await sendFixtureNotice(world.db, world.store, world.officer, {
    caseId: found.ref.id,
    findingId: found.findingId,
    sentOn: day,
  })
  return found
}

export async function draftedOrder(world: OrderWorld, found: CaseWithFinding): Promise<CaseRef> {
  const drafted = must(
    await draftOrder(
      world.db,
      world.officer,
      {
        caseId: found.ref.id,
        findingIds: [found.findingId],
        correctiveAction: 'Remove the shed from the setback.',
        correctiveDeadline: '2027-04-15',
        ceaseImmediately: false,
      },
      signal,
    ),
    'draft',
  )
  return { kind: 'enforcement_order', id: drafted.orderId }
}

export async function orderRowOf(db: Db, ref: CaseRef) {
  const [row] = await db.select().from(enforcementOrders).where(eq(enforcementOrders.id, ref.id))
  if (row === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no such order')
  return row
}

export async function issuedXxOrder(
  world: OrderWorld,
  found: CaseWithFinding,
  issuedOn: string,
): Promise<CaseRef> {
  const order = await draftedOrder(world, found)
  const { rowVersion } = await orderRowOf(world.db, order)
  must(
    await issueOrder(
      world.db,
      world.store,
      world.officer,
      { orderId: order.id, issuedOn, expectedRowVersion: rowVersion },
      signal,
      at(issuedOn),
    ),
    'issue',
  )
  return order
}

export async function openedReadyOrder(world: OrderWorld, found: CaseWithFinding, day: string) {
  const order = await draftedOrder(world, found)
  const { rowVersion } = await orderRowOf(world.db, order)
  await world.db.transaction(async (tx) =>
    must(
      await openRunnerCase(
        tx,
        world.officer,
        { case: order, onDate: day as CivilDate, expectedRowVersion: rowVersion },
        signal,
        at(day),
      ),
      'open order',
    ),
  )
  return order
}

export async function movesOf(db: Db, ref: CaseRef) {
  return (await caseTransitionsFor(db, ref)).filter((m) => m.supersededAt === null)
}
