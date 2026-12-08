import { asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  caseHolds,
  clocks,
  escrowAccounts,
  escrowEntries,
  ledgerAllocations,
  townPayables,
} from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { liveDisclosure } from '@/features/disclosure/store'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { at16, type LifecycleWorld, move, openSiteReview } from '@/test/lifecycleFixtures'
import { applicationDocument } from '@/test/mapAmendmentSteps'
import { XX_SR_DECISION_KEY } from '@/test/packs/xx/lifecycleRules'
import { setupExtensionWorld } from '@/test/packs/xx/vocabulary/clockExtensionsWorld'
import {
  ESCROW_INITIAL_FIELD,
  XX_ESCROW,
  XX_ESCROW_LOW,
  XX_ESCROW_MOVES,
} from '@/test/packs/xx/vocabulary/refundsEscrow'
import { postAction, submitPanelForm } from '@/test/panelForm'
import { staffActor } from '@/test/parcels'

let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupExtensionWorld(handle.db, XX_ESCROW)
  ref = await openSiteReview(handle.db, world, '2027-01-04')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function openAccount(): Promise<string> {
  const sent = await submitPanelForm(
    handle.db,
    world.staff,
    ref,
    XX_ESCROW_MOVES.open,
    { acted_on: '2027-01-04', [ESCROW_INITIAL_FIELD]: '6000.00' },
    at16('2027-01-04'),
  )
  expect(sent).toMatchObject({ ok: true })
  const [account] = await handle.db
    .select()
    .from(escrowAccounts)
    .where(eq(escrowAccounts.caseId, ref.id))
  return account?.id ?? ''
}

async function deposit(accountId: string, dollars: string, day: string) {
  const { escrowDepositAction } = await import('@/app/(staff)/staff/money/escrowActions')
  return await postAction(
    handle.db,
    world.staff,
    escrowDepositAction,
    { accountId, depositedOn: day, amount: dollars, method: 'cash', payerName: 'Pat Applicant' },
    at16(day),
  )
}

async function voucher(accountId: string, dollars: string, day: string, actor?: Actor) {
  const { escrowVoucherAction } = await import('@/app/(staff)/staff/money/escrowActions')
  return await postAction(
    handle.db,
    actor ?? (await staffActor(handle.db, 'finance')),
    escrowVoucherAction,
    {
      accountId,
      voucherOn: day,
      amount: dollars,
      professional: 'Rowan Engineering',
      documentId: await applicationDocument(handle.db, ref.id, 'Engineer invoice'),
    },
    at16(day),
  )
}

async function closeOut(accountId: string, day: string, actor?: Actor) {
  const { closeEscrowAction } = await import('@/app/(staff)/staff/money/escrowActions')
  return await postAction(
    handle.db,
    actor ?? (await staffActor(handle.db, 'finance')),
    closeEscrowAction,
    { accountId, closedOn: day },
    at16(day),
  )
}

async function decisionClock() {
  const [clock] = await handle.db
    .select()
    .from(clocks)
    .where(eq(clocks.ruleKey, XX_SR_DECISION_KEY))
  return clock
}

async function lowHolds() {
  return (
    await handle.db.select().from(caseHolds).where(eq(caseHolds.holdKind, XX_ESCROW_LOW))
  ).map((h) => [h.placedOn, h.releasedOn, h.sourceKind, h.sourceId])
}

async function disclosed(): Promise<boolean | undefined> {
  return (await liveDisclosure(handle.db, ref, 'rule'))?.disclosed
}

describe('an escrow account with a low-balance hold', () => {
  it('holds deposits, draws vouchers, pauses review when low and refunds at close-out', async () => {
    const accountId = await openAccount()
    expect(await deposit(accountId, '6000.00', '2027-01-04')).toMatchObject({ ok: true })
    expect(await move(handle.db, world, ref, 'take_up', {}, '2027-01-15')).toMatchObject({
      ok: true,
    })
    expect(await decisionClock()).toMatchObject({ currentDue: '2027-02-15', status: 'running' })
    expect(await disclosed()).toBe(true)

    expect(await voucher(accountId, '4500.00', '2027-02-01')).toMatchObject({ ok: true })
    expect(await lowHolds()).toEqual([['2027-02-01', null, 'escrow_account', accountId]])
    expect(await decisionClock()).toMatchObject({ status: 'stopped' })
    expect(await disclosed()).toBe(false)

    expect(await voucher(accountId, '2000.00', '2027-02-05')).toEqual({
      ok: false,
      error: 'That is more than the escrow holds.',
    })

    expect(await deposit(accountId, '1000.00', '2027-02-10')).toMatchObject({ ok: true })
    expect(await lowHolds()).toEqual([['2027-02-01', '2027-02-10', 'escrow_account', accountId]])
    expect(await decisionClock()).toMatchObject({ currentDue: '2027-02-24', status: 'running' })
    expect(await disclosed()).toBe(true)

    expect(await closeOut(accountId, '2028-01-04')).toMatchObject({ ok: true })
    const payables = await handle.db
      .select()
      .from(townPayables)
      .where(eq(townPayables.caseId, ref.id))
      .orderBy(asc(townPayables.kind))
    expect(payables.map((p) => [p.kind, p.principalCents, p.ledgerRefundableCents])).toEqual([
      ['escrow_refund', 250000, 250000],
      ['interest', 2500, 0],
    ])
    const entries = await handle.db
      .select()
      .from(escrowEntries)
      .where(eq(escrowEntries.accountId, accountId))
      .orderBy(asc(escrowEntries.createdAt))
    expect(entries.map((e) => [e.kind, e.cents])).toEqual([
      ['deposit', 600000],
      ['voucher', 450000],
      ['deposit', 100000],
      ['refund', 250000],
      ['interest', 2500],
    ])
    const [account] = await handle.db
      .select()
      .from(escrowAccounts)
      .where(eq(escrowAccounts.id, accountId))
    expect(account?.closedOn).toBe('2028-01-04')
    expect(await voucher(accountId, '1.00', '2028-01-05')).toEqual({
      ok: false,
      error: 'This escrow account is closed.',
    })
  })

  it('posts each deposit to the ledger as escrow, not as a fee', async () => {
    const accountId = await openAccount()
    await deposit(accountId, '6000.00', '2027-01-04')
    expect(
      (await handle.db.select().from(ledgerAllocations)).map((a) => [a.targetKind, a.amountCents]),
    ).toEqual([['escrow_deposit', 600000]])
  })

  it('pays the escrow refund out of the deposit on the ledger', async () => {
    const accountId = await openAccount()
    await deposit(accountId, '6000.00', '2027-01-04')
    expect(await closeOut(accountId, '2027-01-04')).toMatchObject({ ok: true })
    const [payable] = await handle.db
      .select()
      .from(townPayables)
      .where(eq(townPayables.kind, 'escrow_refund'))
    const [entry] = await handle.db
      .select()
      .from(escrowEntries)
      .where(eq(escrowEntries.kind, 'deposit'))
    const { payOutAction } = await import('@/app/(staff)/staff/money/actions')
    const sent = await postAction(
      handle.db,
      await staffActor(handle.db, 'finance'),
      payOutAction,
      {
        payableId: payable?.id ?? '',
        paidOn: '2027-01-05',
        payeeName: 'Pat Applicant',
        method: 'check',
        reference: 'Check 2208',
        reversesEntryId: entry?.ledgerEntryId ?? '',
      },
      at16('2027-01-05'),
    )
    expect(sent).toMatchObject({ ok: true })
    expect(
      (await handle.db.select().from(ledgerAllocations)).map((a) => [a.targetKind, a.amountCents]),
    ).toEqual([
      ['escrow_deposit', 600000],
      ['escrow_deposit', -600000],
    ])
  })

  it('lets only staff who may pay money out draw a voucher or close the account', async () => {
    const accountId = await openAccount()
    await deposit(accountId, '6000.00', '2027-01-04')
    const refused = { ok: false, error: 'You do not have permission to do this.' }
    expect(await voucher(accountId, '100.00', '2027-02-01', world.staff)).toEqual(refused)
    expect(await closeOut(accountId, '2027-02-01', world.staff)).toEqual(refused)
    const entries = await handle.db
      .select()
      .from(escrowEntries)
      .where(eq(escrowEntries.accountId, accountId))
    expect(entries.map((e) => e.kind)).toEqual(['deposit'])
  })

  it('closes the account through the move that names it', async () => {
    const accountId = await openAccount()
    await deposit(accountId, '6000.00', '2027-01-04')
    await move(handle.db, world, ref, 'take_up', {}, '2027-01-15')
    const sent = await submitPanelForm(
      handle.db,
      world.staff,
      ref,
      XX_ESCROW_MOVES.close,
      { acted_on: '2027-03-01' },
      at16('2027-03-01'),
    )
    expect(sent).toMatchObject({ ok: true })
    const payables = await handle.db.select().from(townPayables).orderBy(asc(townPayables.kind))
    expect(payables.map((p) => [p.kind, p.principalCents])).toEqual([
      ['escrow_refund', 600000],
      ['interest', 921],
    ])
  })
})
