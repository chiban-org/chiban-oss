import { asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { caseHolds, escrowAccounts, escrowEntries, ledgerEntries } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { at16, openSiteReview } from '@/test/lifecycleFixtures'
import { setupExtensionWorld } from '@/test/packs/xx/vocabulary/clockExtensionsWorld'
import {
  ESCROW_INITIAL_FIELD,
  XX_ESCROW,
  XX_ESCROW_LOW,
  XX_ESCROW_MOVES,
} from '@/test/packs/xx/vocabulary/refundsEscrow'
import { postAction, submitPanelForm } from '@/test/panelForm'
import { staffActor } from '@/test/parcels'

const DAY = '2027-01-04'

let handle: TestDb
let finance: Actor
let ref: CaseRef
let accountId: string
let depositEntryId: string

beforeEach(async () => {
  handle = await makeTestDb()
  const world = await setupExtensionWorld(handle.db, XX_ESCROW)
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
  const { escrowDepositAction } = await import('@/app/(staff)/staff/money/escrowActions')
  const sent = await postAction(
    handle.db,
    world.staff,
    escrowDepositAction,
    {
      accountId,
      depositedOn: DAY,
      amount: '6000.00',
      method: 'check',
      checkNumber: '4410',
      payerName: 'Pat Applicant',
    },
    at16(DAY),
  )
  expect(sent).toMatchObject({ ok: true })
  const [deposit] = await handle.db.select().from(escrowEntries)
  depositEntryId = deposit?.ledgerEntryId ?? ''
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function payments() {
  return await import('@/app/(staff)/staff/payments/actions')
}

describe('a returned check on an escrow deposit', () => {
  it('takes the deposit back out of the escrow balance and holds the case', async () => {
    const sent = await postAction(
      handle.db,
      finance,
      (await payments()).returnedCheckAction,
      { entryId: depositEntryId, returnedOn: '2027-01-11', reason: 'The bank returned the check' },
      at16('2027-01-12'),
    )
    expect(sent).toMatchObject({ ok: true })
    const entries = await handle.db
      .select()
      .from(escrowEntries)
      .where(eq(escrowEntries.accountId, accountId))
      .orderBy(asc(escrowEntries.createdAt))
    expect(entries.map((e) => [e.kind, e.cents])).toEqual([
      ['deposit', 600000],
      ['returned', 600000],
    ])
    const [returned] = await handle.db
      .select()
      .from(ledgerEntries)
      .where(eq(ledgerEntries.entryType, 'returned_check'))
    expect(entries[1]?.ledgerEntryId).toBe(returned?.id)
    const holds = await handle.db
      .select()
      .from(caseHolds)
      .where(eq(caseHolds.holdKind, XX_ESCROW_LOW))
    expect(holds.map((h) => [h.sourceKind, h.sourceId, h.releasedOn])).toEqual([
      ['escrow_account', accountId, null],
    ])
  })
})

describe('a refund of an escrow deposit', () => {
  it('is refused, because escrow is paid back at close-out', async () => {
    const sent = await postAction(
      handle.db,
      finance,
      (await payments()).refundAction,
      {
        entryId: depositEntryId,
        applicationId: ref.id,
        amount: '100.00',
        reason: 'The applicant asked for it back',
      },
      at16('2027-01-12'),
    )
    expect(sent).toEqual({
      ok: false,
      error: 'An escrow deposit is paid back when the escrow closes, not refunded here.',
    })
    expect(
      await handle.db.select().from(ledgerEntries).where(eq(ledgerEntries.entryType, 'refund')),
    ).toEqual([])
  })
})
