import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { citationFineSchedule } from '@/db/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { type EnforcementWorld, setupEnforcementWorld } from '@/test/enforcementFixtures'

let handle: TestDb
let world: EnforcementWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupEnforcementWorld(handle.db)
})
afterEach(async () => {
  await handle.drop()
})

function entry(amounts: {
  fineCents: number | null
  uncontestedFineCents: number | null
  contestedMaxCents: number | null
}) {
  return handle.db.insert(citationFineSchedule).values({
    offerKey: 'zoning',
    ordinanceSection: 'Vellmora Zoning Code 7.2',
    label: 'Parking in a front yard',
    ...amounts,
    effectiveFrom: '2027-01-01',
    civilOffenseConfirmedBy: world.admin.userId,
    civilOffenseConfirmedAt: new Date(),
    createdBy: world.admin.userId,
  })
}

describe('the fine schedule amount check', () => {
  it.each([
    [{ fineCents: null, uncontestedFineCents: null, contestedMaxCents: null }],
    [{ fineCents: null, uncontestedFineCents: 5000, contestedMaxCents: null }],
    [{ fineCents: null, uncontestedFineCents: null, contestedMaxCents: 25000 }],
  ])('refuses an entry missing the amounts its model needs: %o', async (amounts) => {
    await expect(entry(amounts)).rejects.toMatchObject({
      cause: { constraint: 'citation_fine_schedule_one_model' },
    })
  })

  it('accepts a single fine and a pair of fines', async () => {
    await entry({ fineCents: 10000, uncontestedFineCents: null, contestedMaxCents: null })
    await entry({ fineCents: null, uncontestedFineCents: 5000, contestedMaxCents: 25000 })
  })
})
