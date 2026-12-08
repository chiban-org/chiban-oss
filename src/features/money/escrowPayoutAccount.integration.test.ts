import { and, asc, eq, isNull } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { escrowAccounts, escrowEntries, ledgerEntries, townPayables } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { at16, type LifecycleWorld, openSiteReview } from '@/test/lifecycleFixtures'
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

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupExtensionWorld(handle.db, XX_ESCROW)
  finance = await staffActor(handle.db, 'finance')
  ref = await openSiteReview(handle.db, world, DAY)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function escrow() {
  return await import('@/app/(staff)/staff/money/escrowActions')
}

async function openAccount(): Promise<string> {
  const sent = await submitPanelForm(
    handle.db,
    world.staff,
    ref,
    XX_ESCROW_MOVES.open,
    { acted_on: DAY, [ESCROW_INITIAL_FIELD]: '100.00' },
    at16(DAY),
  )
  expect(sent).toMatchObject({ ok: true })
  const [account] = await handle.db
    .select()
    .from(escrowAccounts)
    .where(and(eq(escrowAccounts.caseId, ref.id), isNull(escrowAccounts.closedOn)))
  return account?.id ?? ''
}

async function deposit(accountId: string): Promise<string> {
  const sent = await postAction(
    handle.db,
    world.staff,
    (await escrow()).escrowDepositAction,
    { accountId, depositedOn: DAY, amount: '100.00', method: 'cash', payerName: 'Pat Applicant' },
    at16(DAY),
  )
  expect(sent).toMatchObject({ ok: true })
  const rows = await handle.db
    .select()
    .from(escrowEntries)
    .where(and(eq(escrowEntries.accountId, accountId), eq(escrowEntries.kind, 'deposit')))
    .orderBy(asc(escrowEntries.createdAt))
  return rows.at(-1)?.ledgerEntryId ?? ''
}

async function closeOut(accountId: string): Promise<void> {
  const sent = await postAction(
    handle.db,
    finance,
    (await escrow()).closeEscrowAction,
    { accountId, closedOn: DAY },
    at16(DAY),
  )
  expect(sent).toMatchObject({ ok: true })
}

async function payOutAgainst(accountId: string, reversesEntryId: string) {
  const [payable] = await handle.db
    .select()
    .from(townPayables)
    .where(and(eq(townPayables.kind, 'escrow_refund'), eq(townPayables.sourceKey, accountId)))
  const { payOutAction } = await import('@/app/(staff)/staff/money/actions')
  return await postAction(
    handle.db,
    finance,
    payOutAction,
    {
      payableId: payable?.id ?? '',
      paidOn: '2027-01-05',
      payeeName: 'Pat Applicant',
      method: 'check',
      reference: 'Check 2212',
      reversesEntryId,
    },
    at16('2027-01-05'),
  )
}

describe('paying out an escrow refund', () => {
  it('refuses a deposit made to another escrow account of the case', async () => {
    const first = await openAccount()
    const firstDeposit = await deposit(first)
    await closeOut(first)
    const second = await openAccount()
    const secondDeposit = await deposit(second)
    expect(await payOutAgainst(first, secondDeposit)).toEqual({
      ok: false,
      error: 'Choose a deposit made to this escrow account.',
    })
    expect(
      await handle.db.select().from(ledgerEntries).where(eq(ledgerEntries.entryType, 'refund')),
    ).toEqual([])
    expect(await payOutAgainst(first, firstDeposit)).toMatchObject({ ok: true })
  })

  it('pays a close-out refund funded by two deposits in two payouts', async () => {
    const account = await openAccount()
    const first = await deposit(account)
    const second = await deposit(account)
    await closeOut(account)
    expect(await payOutAgainst(account, first)).toMatchObject({ ok: true })
    const [open] = await handle.db
      .select()
      .from(townPayables)
      .where(eq(townPayables.kind, 'escrow_refund'))
    expect(open?.closedOn).toBeNull()
    expect(await payOutAgainst(account, second)).toMatchObject({ ok: true })
    const [paid] = await handle.db
      .select()
      .from(townPayables)
      .where(eq(townPayables.kind, 'escrow_refund'))
    expect(paid?.closedOn).toBe('2027-01-05')
  })
})
