import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { restrictionFeeRefundDue } from '@/features/followUps/refundDue'
import { refundRestrictionFees } from '@/features/followUps/restrictionRefund'
import { feeBalance } from '@/features/ledger/feeBalance'
import { setActivePackForTest } from '@/features/packs/registry'
import type { BoardWorld } from '@/test/boardFixtures'
import type { TestDb } from '@/test/db'
import { createFakeProcessor } from '@/test/fakes/fakeProcessor'
import { FOLLOW_UP_NOW, finalAction, setupFollowUpWorld } from '@/test/followUpFixtures'
import {
  cardPaidMixedRezoning,
  paidMixedRezoning,
  publishMixedFees,
} from '@/test/followUpMixedRefundFixtures'
import { staffActor } from '@/test/parcels'
import { setupPayments } from '@/test/paymentFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: BoardWorld

beforeEach(async () => {
  ;({ handle, world } = await setupFollowUpWorld())
  await publishMixedFees()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function approvedWithoutRestriction(): Promise<string> {
  const id = await paidMixedRezoning()
  await finalAction(id, 'approved', d('2027-05-03'))
  return id
}

describe("refunding the clerk's fee from one receipt that also paid other fees", () => {
  it('refunds only the clerk lines, once, and leaves nothing to collect again', async () => {
    const id = await approvedWithoutRestriction()
    expect((await restrictionFeeRefundDue(handle.db, id, signal))?.cents).toBe(5000)
    const finance = await staffActor(handle.db, 'finance')
    expect(
      await refundRestrictionFees(handle.db, finance, { applicationId: id }, signal, {
        now: FOLLOW_UP_NOW,
      }),
    ).toEqual({ ok: true, value: { refundedCents: 5000, pending: false } })
    expect(await restrictionFeeRefundDue(handle.db, id, signal)).toBeNull()
    const balance = await feeBalance(handle.db, id, signal)
    expect(balance.dueCents).toBe(0)
    expect(balance.lines.map((l) => [l.feeCode, l.assessedCents, l.paidCents])).toEqual([
      ['application', 5000, 5000],
      ['clerk_filing', 0, 0],
      ['clerk_completion', 0, 0],
    ])
    expect(
      await refundRestrictionFees(handle.db, finance, { applicationId: id }, signal, {
        now: FOLLOW_UP_NOW,
      }),
    ).toEqual({ ok: false, error: 'no_refund_due' })
  })

  it('refuses someone who cannot refund payments', async () => {
    const id = await approvedWithoutRestriction()
    const staff = await staffActor(handle.db, 'staff')
    expect(await refundRestrictionFees(handle.db, staff, { applicationId: id }, signal)).toEqual({
      ok: false,
      error: 'forbidden',
    })
  })

  it('zeroes the clerk lines even while the card refund is still pending at the processor', async () => {
    const { accountId } = await setupPayments(handle.db, world.admin)
    const id = await cardPaidMixedRezoning(accountId)
    await finalAction(id, 'approved', d('2027-05-03'))
    const fake = createFakeProcessor()
    fake.refundStatus = 'pending'
    const finance = await staffActor(handle.db, 'finance')
    expect(
      await refundRestrictionFees(handle.db, finance, { applicationId: id }, signal, {
        now: FOLLOW_UP_NOW,
        processorFactory: () => fake,
      }),
    ).toEqual({ ok: true, value: { refundedCents: 5000, pending: true } })
    const balance = await feeBalance(handle.db, id, signal)
    expect(balance.lines.map((l) => [l.feeCode, l.assessedCents])).toEqual([
      ['application', 5000],
      ['clerk_filing', 0],
      ['clerk_completion', 0],
    ])
  })
})
