import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, clocks } from '@/db/schema'
import { restrictionFeeRefundDue } from '@/features/followUps/refundDue'
import { setActivePackForTest } from '@/features/packs/registry'
import type { TestDb } from '@/test/db'
import { finalAction, setupFollowUpWorld } from '@/test/followUpFixtures'
import {
  deniedPaidRezoning,
  paidRezoning,
  publishClerkFees,
  refundBothLines,
  withdrawnPaidRezoning,
} from '@/test/followUpRefundFixtures'
import { XX_RESTRICTION_FEE } from '@/test/packs/xx/followUps'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb

beforeEach(async () => {
  ;({ handle } = await setupFollowUpWorld())
  await publishClerkFees()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe("the clerk's fee refund prompt", () => {
  it('prompts a refund of both paid lines when a rezoning is approved without conditions', async () => {
    const id = await paidRezoning()
    await finalAction(id, 'approved', d('2027-05-03'))
    expect(await restrictionFeeRefundDue(handle.db, id, signal)).toEqual({
      cents: 5650,
      lines: [
        { feeCode: 'clerk_filing', label: 'clerk_filing', paidCents: 4600 },
        { feeCode: 'clerk_completion', label: 'clerk_completion', paidCents: 1050 },
      ],
      citation: XX_RESTRICTION_FEE.citation,
    })
  })

  it('prompts a refund on denial and on withdrawal', async () => {
    expect(
      (await restrictionFeeRefundDue(handle.db, await deniedPaidRezoning(), signal))?.cents,
    ).toBe(5650)
    expect(
      (await restrictionFeeRefundDue(handle.db, await withdrawnPaidRezoning(), signal))?.cents,
    ).toBe(5650)
  })

  it('prompts nothing while undecided or when a restriction was imposed', async () => {
    const pending = await paidRezoning()
    expect(await restrictionFeeRefundDue(handle.db, pending, signal)).toBeNull()
    await finalAction(pending, 'approved_with_conditions', d('2027-05-03'))
    expect(await restrictionFeeRefundDue(handle.db, pending, signal)).toBeNull()
  })

  it('prompts nothing once staff refund the lines through the ledger', async () => {
    const id = await deniedPaidRezoning()
    await refundBothLines(id)
    expect(await restrictionFeeRefundDue(handle.db, id, signal)).toBeNull()
  })

  it('prompts nothing once a request reopens the decision and supersedes its final action', async () => {
    const id = await paidRezoning()
    await finalAction(id, 'approved_with_conditions', d('2027-05-03'))
    await handle.db
      .update(clocks)
      .set({ status: 'superseded', supersededReason: 'outcome_superseded' })
      .where(and(eq(clocks.applicationId, id), eq(clocks.startEvent, 'final_action_taken')))
    await handle.db
      .update(applications)
      .set({ state: 'under_review' })
      .where(eq(applications.id, id))
    expect(await restrictionFeeRefundDue(handle.db, id, signal)).toBeNull()
  })

  it('a later final action that ends the restriction brings the prompt back', async () => {
    const id = await paidRezoning()
    await finalAction(id, 'approved_with_conditions', d('2027-08-15'))
    await finalAction(id, 'approved', d('2027-08-05'))
    expect((await restrictionFeeRefundDue(handle.db, id, signal))?.cents).toBe(5650)
  })
})
