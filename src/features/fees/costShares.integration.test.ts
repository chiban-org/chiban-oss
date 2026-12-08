import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { feeAssessments } from '@/db/schema'
import { assessFees } from '@/features/fees/assess'
import { allocateToDueLines, feeBalance } from '@/features/ledger/feeBalance'
import { postEntry } from '@/features/ledger/postEntry'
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

async function pay(applicationId: string, amountCents: number) {
  const balance = await feeBalance(handle.db, applicationId, signal)
  const posted = await handle.db.transaction((tx) =>
    postEntry(
      tx,
      {
        entryType: 'payment',
        method: 'cash',
        amountCents,
        postedAt: new Date('2027-03-02T15:00:00Z'),
        payerName: 'Pat Owner',
        actor: { kind: 'user', userId: world.staff.userId },
        allocations: allocateToDueLines(applicationId, balance, amountCents),
      },
      signal,
    ),
  )
  expect(posted.ok).toBe(true)
}

describe('cost shares on an assessment', () => {
  it('stores each payer share by fee code and bills the case without the town share', async () => {
    const app = await makeApplication(handle.db, world)
    const assessed = await handle.db.transaction((tx) =>
      assessFees(tx, app.applicationId, 'at_approval', world.staff, signal),
    )
    expect(assessed.ok && assessed.value.totalCents).toBe(25501)
    const [row] = await handle.db
      .select()
      .from(feeAssessments)
      .where(eq(feeAssessments.applicationId, app.applicationId))
    expect(row?.payerShares).toEqual({
      road: [
        { payer: 'town', cents: 15000 },
        { payer: 'owner', cents: 15001 },
      ],
      plan: [
        { payer: 'owner', cents: 6000 },
        { payer: 'agent', cents: 4000 },
      ],
    })
  })

  it('gives each party its balance, paying the first party listed first', async () => {
    const app = await makeApplication(handle.db, world)
    await handle.db.transaction((tx) =>
      assessFees(tx, app.applicationId, 'at_approval', world.staff, signal),
    )
    await pay(app.applicationId, 22001)
    const balance = await feeBalance(handle.db, app.applicationId, signal)
    expect(balance.dueCents).toBe(3500)
    expect(balance.lines.map((l) => [l.feeCode, l.payers])).toEqual([
      ['road', [{ payer: 'owner', assessedCents: 15001, paidCents: 15001, dueCents: 0 }]],
      [
        'plan',
        [
          { payer: 'owner', assessedCents: 6000, paidCents: 6000, dueCents: 0 },
          { payer: 'agent', assessedCents: 4000, paidCents: 1000, dueCents: 3000 },
        ],
      ],
      ['filing', undefined],
    ])
  })

  it('stores no shares when no line has any', async () => {
    await saveAndPublish(handle.db, world.admin, 'fee_schedule', 'bp-fees', {
      key: 'bp-fees',
      lines: [XX_COST_SHARE_SCHEDULE.lines[2]],
    })
    const app = await makeApplication(handle.db, world)
    await handle.db.transaction((tx) =>
      assessFees(tx, app.applicationId, 'at_approval', world.staff, signal),
    )
    const [row] = await handle.db
      .select()
      .from(feeAssessments)
      .where(eq(feeAssessments.applicationId, app.applicationId))
    expect(row?.payerShares).toBeNull()
    const balance = await feeBalance(handle.db, app.applicationId, signal)
    expect(balance.lines[0]).not.toHaveProperty('payers')
  })
})
