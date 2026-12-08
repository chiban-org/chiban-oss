import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { feeAssessments } from '@/db/schema'
import { assessFees } from '@/features/fees/assess'
import { clearRestrictionAssessment } from '@/features/followUps/clearRestrictionAssessment'
import { feeBalance } from '@/features/ledger/feeBalance'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_COST_SHARE_SCHEDULE } from '@/test/packs/xx/vocabulary/feeLines'

const signal = new AbortController().signal
let handle: TestDb
let world: PermitWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
  await saveAndPublish(handle.db, world.admin, 'fee_schedule', 'bp-fees', XX_COST_SHARE_SCHEDULE)
})
afterEach(async () => {
  await handle.drop()
})

describe('clearing restriction fees on a shared assessment', () => {
  it('keeps the shares of the other lines and zeroes the cleared line', async () => {
    const app = await makeApplication(handle.db, world)
    await handle.db.transaction(async (tx) => {
      await assessFees(tx, app.applicationId, 'at_approval', world.staff, signal)
      await clearRestrictionAssessment(
        tx,
        world.staff,
        { applicationId: app.applicationId, stage: 'at_approval', feeCodes: new Set(['plan']) },
        signal,
      )
    })
    const rows = await handle.db
      .select()
      .from(feeAssessments)
      .where(eq(feeAssessments.applicationId, app.applicationId))
    const latest = rows.find((r) => r.sequence === 2)
    expect(latest?.payerShares).toEqual({
      road: [
        { payer: 'town', cents: 15000 },
        { payer: 'owner', cents: 15001 },
      ],
      plan: [
        { payer: 'owner', cents: 0 },
        { payer: 'agent', cents: 0 },
      ],
    })
    const balance = await feeBalance(handle.db, app.applicationId, signal)
    expect(balance.lines.find((l) => l.feeCode === 'road')?.payers).toEqual([
      { payer: 'owner', assessedCents: 15001, paidCents: 0, dueCents: 15001 },
    ])
  })
})
