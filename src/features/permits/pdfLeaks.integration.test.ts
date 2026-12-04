import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { receipts } from '@/db/schema'
import { recordCounterPayment } from '@/features/counter/counterPayment'
import { buildReceiptPdf } from '@/features/ledger/receiptPdf'
import { makeTestDb, type TestDb } from '@/test/db'
import { findIsoDates } from '@/test/leaks'
import {
  lineAllocation,
  setupTradeWorld,
  submittedTrade,
  type TradeFixture,
  tryIssue,
} from '@/test/ledgerFixtures'
import { pdfText } from '@/test/pdfText'

const signal = new AbortController().signal
const NOON = new Date('2027-03-02T17:00:00Z')
let handle: TestDb
let trade: TradeFixture
let receiptId: string

beforeEach(async () => {
  handle = await makeTestDb()
  const { world } = await setupTradeWorld(handle.db)
  trade = await submittedTrade(handle.db, world)
  const paid = await recordCounterPayment(
    handle.db,
    trade.world.staff,
    {
      method: 'cash',
      amountCents: 4500,
      payerName: 'Pat Smith',
      allocations: [lineAllocation(trade, 4500)],
    },
    signal,
    NOON,
  )
  if (!paid.ok) throw new Error(paid.error)
  const [receipt] = await handle.db
    .select({ id: receipts.id })
    .from(receipts)
    .where(eq(receipts.number, paid.value.receiptNumber))
  receiptId = receipt?.id ?? ''
  expect((await tryIssue(handle.db, trade)).ok).toBe(true)
})
afterEach(async () => {
  await handle.drop()
})

describe('human-readable dates in generated PDFs', () => {
  it('receipt pdf prints the business date in words', async () => {
    const built = await buildReceiptPdf(handle.db, receiptId, signal)
    if (!built.ok) throw new Error(built.error)
    const text = await pdfText(built.value)
    expect(findIsoDates(text)).toEqual([])
    expect(text).toContain('March 2, 2027')
  })
})
