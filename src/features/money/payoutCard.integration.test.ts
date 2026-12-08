import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, projectParties, townPayablePayouts, townPayables } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { feeBalance } from '@/features/ledger/feeBalance'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { payOut } from '@/features/money/payout'
import { setActivePackForTest } from '@/features/packs/registry'
import { createAttempt } from '@/features/payments/attempts'
import type { ProcessorPaymentState } from '@/features/payments/processors/types'
import { reconcileAttempt } from '@/features/payments/reconcileAttempt'
import { makeTestDb, type TestDb } from '@/test/db'
import { createFakeProcessor, type FakeProcessor } from '@/test/fakes/fakeProcessor'
import { at16, type LifecycleWorld, move, openSiteReview } from '@/test/lifecycleFixtures'
import { setupExtensionWorld } from '@/test/packs/xx/vocabulary/clockExtensionsWorld'
import { xxRefundPack } from '@/test/packs/xx/vocabulary/refunds'
import { postAction, submitPanelForm } from '@/test/panelForm'
import { staffActor } from '@/test/parcels'
import { processorState, setupPayments } from '@/test/paymentFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

let handle: TestDb
let world: LifecycleWorld
let finance: Actor
let ref: CaseRef
let fake: FakeProcessor
let attempt: { attemptId: string; amountCents: number }
let payer: { id: string; name: string }

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupExtensionWorld(handle.db, xxRefundPack('met_late'))
  await setupPayments(handle.db, world.admin)
  finance = await staffActor(handle.db, 'finance')
  fake = createFakeProcessor()
  ref = await openSiteReview(handle.db, world, '2027-01-04')
  await move(handle.db, world, ref, 'take_up', {}, '2027-01-15')
  const [app] = await handle.db.select().from(applications).where(eq(applications.id, ref.id))
  const [party] = await handle.db
    .select()
    .from(projectParties)
    .where(eq(projectParties.projectId, app?.projectId ?? ''))
  payer = { id: party?.id ?? '', name: party?.name ?? '' }
  const created = await handle.db.transaction((tx) =>
    createAttempt(
      tx,
      world.staff,
      { channel: 'card_online', applicationIds: [ref.id], payerName: payer.name },
      signal,
    ),
  )
  if (!created.ok) throw new Error(created.error)
  attempt = created.value
  await reportState([])
  await decideLate()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

type Refunds = ProcessorPaymentState['refunds']

async function reportState(refunds: Refunds): Promise<void> {
  const state = processorState({ amountCents: attempt.amountCents, refunds })
  fake.setState('pi_1', state)
  await handle.db.transaction((tx) =>
    reconcileAttempt(tx, attempt.attemptId, state, { kind: 'event' }, signal, at16('2027-01-05')),
  )
}

async function decideLate(): Promise<void> {
  const sent = await submitPanelForm(
    handle.db,
    world.staff,
    ref,
    'decide',
    {
      outcome: 'grant',
      voted_on: '2027-02-18',
      motion: 'Move to grant.',
      votes_for: '4',
      votes_against: '1',
      votes_abstain: '0',
      votes_recused: '0',
    },
    at16('2027-02-18'),
  )
  expect(sent).toMatchObject({ ok: true })
}

async function payable() {
  const [row] = await handle.db.select().from(townPayables).where(eq(townPayables.caseId, ref.id))
  return row!
}

async function cardEntry(): Promise<string> {
  const { ledgerEntries } = await import('@/db/schema')
  const [entry] = await handle.db
    .select()
    .from(ledgerEntries)
    .where(eq(ledgerEntries.entryType, 'payment'))
  return entry?.id ?? ''
}

async function payToPayer(day: string) {
  return await handle.db.transaction(
    async (tx) =>
      await payOut(
        tx,
        {
          payableId: (await payable()).id,
          paidOn: day as CivilDate,
          payee: { partyId: payer.id },
          method: 'card',
          reference: 'Card refund',
          reversesEntryId: await cardEntry(),
          processorDeps: { processorFactory: () => fake },
        },
        finance,
        signal,
      ),
  )
}

async function payoutRows() {
  return (await handle.db.select().from(townPayablePayouts)).map((p) => [
    p.cents,
    p.status,
    p.ledgerEntryId === null ? null : 'ledger',
  ])
}

describe('paying out a refund against a card payment', () => {
  it('refuses a payee other than the card payer', async () => {
    const [app] = await handle.db.select().from(applications).where(eq(applications.id, ref.id))
    const [other] = await handle.db
      .insert(projectParties)
      .values({
        projectId: app?.projectId ?? '',
        name: 'Quinn Owner',
        role: 'owner',
        addedBy: world.staff.userId,
      })
      .returning()
    const { payOutAction } = await import('@/app/(staff)/staff/money/actions')
    const sent = await postAction(
      handle.db,
      finance,
      payOutAction,
      {
        payableId: (await payable()).id,
        payeePartyId: other?.id ?? '',
        reversesEntryId: await cardEntry(),
        paidOn: '2027-03-01',
        method: 'check',
        reference: 'Check 2215',
      },
      at16('2027-03-01'),
    )
    expect(sent).toEqual({
      ok: false,
      error: 'A card payment is refunded only to the person who paid it.',
    })
    expect(fake.refunds).toEqual([])
  })

  it('refunds the card payer and closes the payable', async () => {
    expect(await payToPayer('2027-03-01')).toMatchObject({ ok: true })
    expect(fake.refunds).toEqual([{ objectId: 'pi_1', amountCents: 5000 }])
    expect((await payable()).closedOn).toBe('2027-03-01')
    expect(await payoutRows()).toEqual([[5000, 'paid', 'ledger']])
  })
})

describe('a card refund the processor leaves pending', () => {
  beforeEach(async () => {
    fake.refundStatus = 'pending'
    expect(await payToPayer('2027-03-01')).toMatchObject({ ok: true })
  })

  it('keeps the payable open and refuses another payout meanwhile', async () => {
    expect((await payable()).closedOn).toBeNull()
    expect(await payoutRows()).toEqual([[5000, 'pending', null]])
    expect(await payToPayer('2027-03-02')).toEqual({ ok: false, error: 'refund_pending' })
    expect((await feeBalance(handle.db, ref.id, signal)).dueCents).toBe(0)
  })

  it('closes the payable when the processor reports the refund succeeded', async () => {
    await reportState([{ objectId: 're_fake_1', amountCents: 5000, status: 'succeeded' }])
    expect(await payoutRows()).toEqual([[5000, 'paid', 'ledger']])
    expect((await payable()).closedOn).not.toBeNull()
    expect((await feeBalance(handle.db, ref.id, signal)).dueCents).toBe(0)
  })

  it('reopens the payable to another payout when the refund fails', async () => {
    await reportState([{ objectId: 're_fake_1', amountCents: 5000, status: 'failed' }])
    expect(await payoutRows()).toEqual([[5000, 'failed', null]])
    expect((await payable()).closedOn).toBeNull()
    fake.refundStatus = 'succeeded'
    expect(await payToPayer('2027-03-03')).toMatchObject({ ok: true })
    expect((await payable()).closedOn).toBe('2027-03-03')
  })
})
