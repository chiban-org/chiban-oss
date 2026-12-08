import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { escrowAccounts, escrowEntries } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { receiptLines } from '@/features/ledger/receiptPdf'
import { refundableLines } from '@/features/ledger/refundableLines'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { cashReceiptsReport } from '@/features/reports/cashReceipts'
import { revenueReport } from '@/features/reports/revenue'
import { makeTestDb, type TestDb } from '@/test/db'
import { at16, openSiteReview } from '@/test/lifecycleFixtures'
import { setupExtensionWorld } from '@/test/packs/xx/vocabulary/clockExtensionsWorld'
import {
  ESCROW_INITIAL_FIELD,
  XX_ESCROW,
  XX_ESCROW_MOVES,
} from '@/test/packs/xx/vocabulary/refundsEscrow'
import { postAction, submitPanelForm } from '@/test/panelForm'
import { staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const DAY = '2027-01-04' as CivilDate

let handle: TestDb
let finance: Actor
let ref: CaseRef
let entryId: string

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
  const { escrowDepositAction } = await import('@/app/(staff)/staff/money/escrowActions')
  await postAction(
    handle.db,
    world.staff,
    escrowDepositAction,
    {
      accountId: account?.id ?? '',
      depositedOn: DAY,
      amount: '6000.00',
      method: 'cash',
      payerName: 'Pat Applicant',
    },
    at16(DAY),
  )
  const [deposit] = await handle.db.select().from(escrowEntries)
  entryId = deposit?.ledgerEntryId ?? ''
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('an escrow deposit in the ledger readers', () => {
  it('is reported apart from town revenue', async () => {
    const revenue = await revenueReport(handle.db, finance, { from: DAY, to: DAY }, signal)
    expect(revenue.ok && revenue.value.map((r) => [r.kind, r.label, r.netCents])).toEqual(
      expect.arrayContaining([
        ['escrow_deposit', 'Escrow deposits held (not town revenue)', 600000],
      ]),
    )
    expect(revenue.ok && revenue.value.some((r) => r.kind === 'fee' && r.netCents === 600000)).toBe(
      false,
    )
  })

  it('has its own row on the cash receipts report', async () => {
    const report = await cashReceiptsReport(handle.db, finance, { date: DAY }, signal)
    expect(report.ok && report.value.rows.map((r) => [r.label, r.totalCents])).toEqual(
      expect.arrayContaining([['Escrow deposit (held, not town revenue)', 600000]]),
    )
  })

  it('is labelled on the receipt and never offered for a fee refund', async () => {
    expect((await receiptLines(handle.db, entryId)).map((l) => [l.label, l.amountCents])).toEqual(
      expect.arrayContaining([[expect.stringContaining('Escrow deposit'), 600000]]),
    )
    expect(await refundableLines(handle.db, entryId, ref.id)).toEqual([])
  })
})
