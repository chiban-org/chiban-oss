import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import { restrictionFeeRefundDue } from '@/features/followUps/refundDue'
import { setActivePackForTest } from '@/features/packs/registry'
import type { TestDb } from '@/test/db'
import {
  finalAction,
  followUpClocks,
  issuedApp,
  moveTo,
  setupFollowUpWorld,
} from '@/test/followUpFixtures'
import { paidRezoning, publishClerkFees } from '@/test/followUpRefundFixtures'
import { categoryOfStateKey } from '@/test/stateKeyCategory'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb

beforeEach(async () => {
  ;({ handle } = await setupFollowUpWorld())
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('follow-ups when an approval closes', () => {
  it.each([
    'revoked_on_appeal',
    'revoked_under_hold',
    'revoked_on_review',
  ] as const)('a closure %s stops them', async (closureReason) => {
    const id = await issuedApp('REZ', 'approved_with_conditions', d('2027-05-03'))
    await moveTo(id, 'closed', { closureReason })
    expect((await followUpClocks(id)).map((c) => c.status)).toEqual(['stopped', 'stopped'])
  })

  it.each([
    'final_inspection_passed',
    'certificate_of_occupancy',
  ] as const)('a closure on completion (%s) keeps them running', async (closureReason) => {
    const id = await issuedApp('REZ', 'approved_with_conditions', d('2027-05-03'))
    await moveTo(id, 'closed', { closureReason })
    expect((await followUpClocks(id)).map((c) => c.status)).toEqual(['running', 'running'])
  })

  it('a revoked approval prompts no clerk fee refund, since a restriction was imposed', async () => {
    await publishClerkFees()
    const id = await paidRezoning()
    await finalAction(id, 'approved_with_conditions', d('2027-05-03'))
    await handle.db
      .update(applications)
      .set({ state: 'issued', stateCategory: categoryOfStateKey('issued'), issuedOn: '2027-05-04' })
      .where(eq(applications.id, id))
    await moveTo(id, 'closed', { closureReason: 'revoked_on_appeal' })
    expect(await restrictionFeeRefundDue(handle.db, id, signal)).toBeNull()
  })

  it('a withdrawal after a conditional approval still prompts the clerk fee refund', async () => {
    await publishClerkFees()
    const id = await paidRezoning()
    await finalAction(id, 'approved_with_conditions', d('2027-05-03'))
    await moveTo(id, 'withdrawn')
    expect((await restrictionFeeRefundDue(handle.db, id, signal))?.cents).toBe(5650)
  })
})
