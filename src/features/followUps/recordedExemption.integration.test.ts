import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordDetermination } from '@/features/determinations/record'
import { restrictionFeeRefundDue } from '@/features/followUps/refundDue'
import { setActivePackForTest } from '@/features/packs/registry'
import type { BoardWorld } from '@/test/boardFixtures'
import type { TestDb } from '@/test/db'
import { finalAction, followUpClocks, setupFollowUpWorld } from '@/test/followUpFixtures'
import { paidRezoning, publishClerkFees } from '@/test/followUpRefundFixtures'
import {
  XX_EXEMPTING_DETERMINATION,
  XX_FOLLOW_UPS_RECORDED_EXEMPT,
} from '@/test/packs/xx/followUps'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: BoardWorld

beforeEach(async () => {
  ;({ handle, world } = await setupFollowUpWorld(XX_FOLLOW_UPS_RECORDED_EXEMPT))
  await publishClerkFees()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function answered(answer: 'inside' | 'outside'): Promise<string> {
  const id = await paidRezoning()
  const recorded = await recordDetermination(
    handle.db,
    world.staff,
    { applicationId: id, key: XX_EXEMPTING_DETERMINATION, answer, reason: '', supplierKey: null },
    signal,
  )
  expect(recorded.ok).toBe(true)
  await finalAction(id, 'approved_with_conditions', d('2027-05-03'))
  return id
}

describe('an approval exempted as already recorded', () => {
  it('starts no certificate follow-up and prompts the clerk fee refund', async () => {
    const id = await answered('inside')
    expect((await followUpClocks(id)).map((c) => c.ruleKey)).toEqual(['xx.follow.map_update'])
    expect((await restrictionFeeRefundDue(handle.db, id, signal))?.cents).toBe(5650)
  })

  it('an unrecorded one starts the certificate follow-up and prompts nothing', async () => {
    const id = await answered('outside')
    expect((await followUpClocks(id)).map((c) => c.ruleKey)).toContain('xx.follow.certificate')
    expect(await restrictionFeeRefundDue(handle.db, id, signal)).toBeNull()
  })
})
