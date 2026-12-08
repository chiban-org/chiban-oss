import { asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { escrowAccounts, escrowEntries, townPayables } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { at16, type LifecycleWorld, openSiteReview } from '@/test/lifecycleFixtures'
import { applicationDocument } from '@/test/mapAmendmentSteps'
import { setupExtensionWorld } from '@/test/packs/xx/vocabulary/clockExtensionsWorld'
import {
  ESCROW_INITIAL_FIELD,
  XX_ESCROW,
  XX_ESCROW_MOVES,
} from '@/test/packs/xx/vocabulary/refundsEscrow'
import { postAction, submitPanelForm } from '@/test/panelForm'
import { staffActor } from '@/test/parcels'

const DAY = '2027-01-04'

let handle: TestDb
let world: LifecycleWorld
let finance: Actor
let ref: CaseRef
let accountId: string

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupExtensionWorld(handle.db, XX_ESCROW)
  finance = await staffActor(handle.db, 'finance')
  ref = await openSiteReview(handle.db, world, DAY)
  await submitPanelForm(
    handle.db,
    world.staff,
    ref,
    XX_ESCROW_MOVES.open,
    { acted_on: DAY, [ESCROW_INITIAL_FIELD]: '6000.00' },
    at16(DAY),
  )
  const [account] = await handle.db
    .select()
    .from(escrowAccounts)
    .where(eq(escrowAccounts.caseId, ref.id))
  accountId = account?.id ?? ''
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function escrow() {
  return await import('@/app/(staff)/staff/money/escrowActions')
}

async function deposit(dollars: string, method: 'cash' | 'check'): Promise<string> {
  const sent = await postAction(
    handle.db,
    world.staff,
    (await escrow()).escrowDepositAction,
    {
      accountId,
      depositedOn: DAY,
      amount: dollars,
      method,
      ...(method === 'check' ? { checkNumber: '4410' } : {}),
      payerName: 'Pat Applicant',
    },
    at16(DAY),
  )
  expect(sent).toMatchObject({ ok: true })
  const rows = await handle.db
    .select()
    .from(escrowEntries)
    .where(eq(escrowEntries.kind, 'deposit'))
    .orderBy(asc(escrowEntries.createdAt))
  return rows.at(-1)?.ledgerEntryId ?? ''
}

async function closeOut(): Promise<void> {
  const sent = await postAction(
    handle.db,
    finance,
    (await escrow()).closeEscrowAction,
    { accountId, closedOn: DAY },
    at16(DAY),
  )
  expect(sent).toMatchObject({ ok: true })
}

async function returnCheck(entryId: string) {
  const { returnedCheckAction } = await import('@/app/(staff)/staff/payments/actions')
  return await postAction(
    handle.db,
    finance,
    returnedCheckAction,
    { entryId, returnedOn: '2027-01-11', reason: 'The bank returned the check' },
    at16('2027-01-12'),
  )
}

async function refundPayable() {
  const [payable] = await handle.db
    .select()
    .from(townPayables)
    .where(eq(townPayables.kind, 'escrow_refund'))
  return payable
}

async function returnedEntries() {
  return (
    await handle.db.select().from(escrowEntries).where(eq(escrowEntries.kind, 'returned'))
  ).map((e) => e.cents)
}

describe('a returned check after the escrow closed', () => {
  it('lowers the close-out refund while it is unpaid', async () => {
    const check = await deposit('6000.00', 'check')
    await deposit('1000.00', 'cash')
    await closeOut()
    expect(await refundPayable()).toMatchObject({ principalCents: 700000 })
    expect(await returnCheck(check)).toMatchObject({ ok: true })
    expect(await refundPayable()).toMatchObject({
      principalCents: 100000,
      ledgerRefundableCents: 100000,
      closedOn: null,
    })
    expect(await returnedEntries()).toEqual([600000])
  })

  it('closes the close-out refund when the returned check was all of it', async () => {
    const check = await deposit('6000.00', 'check')
    await closeOut()
    expect(await returnCheck(check)).toMatchObject({ ok: true })
    expect(await refundPayable()).toMatchObject({
      principalCents: 0,
      ledgerRefundableCents: 0,
      closedOn: '2027-01-11',
    })
  })

  it('records the returned check but leaves a refund already paid out as it is', async () => {
    const check = await deposit('6000.00', 'check')
    const voucher = await postAction(
      handle.db,
      finance,
      (await escrow()).escrowVoucherAction,
      {
        accountId,
        voucherOn: DAY,
        amount: '1000.00',
        professional: 'Rowan Engineering',
        documentId: await applicationDocument(handle.db, ref.id, 'Engineer invoice'),
      },
      at16(DAY),
    )
    expect(voucher).toMatchObject({ ok: true })
    await closeOut()
    const payable = await refundPayable()
    const { payOutAction } = await import('@/app/(staff)/staff/money/actions')
    const paid = await postAction(
      handle.db,
      finance,
      payOutAction,
      {
        payableId: payable?.id ?? '',
        paidOn: '2027-01-05',
        payeeName: 'Pat Applicant',
        method: 'check',
        reference: 'Check 2211',
        reversesEntryId: check,
      },
      at16('2027-01-05'),
    )
    expect(paid).toMatchObject({ ok: true })
    expect(await returnCheck(check)).toMatchObject({ ok: true })
    expect(await returnedEntries()).toEqual([100000])
    expect(await refundPayable()).toMatchObject({
      principalCents: 500000,
      closedOn: '2027-01-05',
    })
  })
})
