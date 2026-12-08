import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { feeAssessments } from '@/db/schema'
import type { FeeComputation } from '@/features/fees/computeFees'
import { feeBalance } from '@/features/ledger/feeBalance'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'

const signal = new AbortController().signal
let handle: TestDb
let world: PermitWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
})
afterEach(async () => {
  await handle.drop()
})

function renewal(cents: number): FeeComputation {
  return {
    lines: [
      {
        code: 'renewal',
        label: 'Renewal',
        due: 'at_renewal',
        amount: { value: cents, source: 'town_setting', replaced: null },
        explanation: [],
      },
    ],
    totalCents: cents,
    complete: true,
  }
}

async function assessRenewal(applicationId: string, sequence: number, payer: string) {
  await handle.db.insert(feeAssessments).values({
    applicationId,
    stage: 'at_renewal',
    sequence,
    scheduleVersionId: crypto.randomUUID(),
    computation: renewal(10000),
    payerShares: { renewal: [{ payer, cents: 10000 }] },
    totalCents: 10000,
    assessedBy: 'Staff',
    assessedAt: new Date(`2027-0${String(sequence)}-01T15:00:00Z`),
  })
}

describe('renewals assessed to different parties', () => {
  it('bills each renewal to the party it was assessed to', async () => {
    const app = await makeApplication(handle.db, world)
    await assessRenewal(app.applicationId, 1, 'owner')
    await assessRenewal(app.applicationId, 2, 'contractor')
    const balance = await feeBalance(handle.db, app.applicationId, signal)
    const line = balance.lines.find((l) => l.feeCode === 'renewal')
    expect(line?.assessedCents).toBe(20000)
    expect(line?.payers).toEqual([
      { payer: 'owner', assessedCents: 10000, paidCents: 0, dueCents: 10000 },
      { payer: 'contractor', assessedCents: 10000, paidCents: 0, dueCents: 10000 },
    ])
  })
})
