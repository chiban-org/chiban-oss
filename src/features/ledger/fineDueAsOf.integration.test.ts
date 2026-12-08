import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { enforcementFines } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { caseFineDueCents } from '@/features/ledger/fineDue'
import { postEntry } from '@/features/ledger/postEntry'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { makeTestDb, type TestDb } from '@/test/db'
import { setupEnforcementWorld } from '@/test/enforcementFixtures'
import { dailyFine, fineCase } from '@/test/packs/xx/vocabulary/finesWorld'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const RECORDED_ON = '2027-03-01' as CivilDate

let handle: TestDb
let staff: Actor
let fined: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  staff = (await setupEnforcementWorld(handle.db)).staff
  fined = await fineCase(handle.db, staff, new Date('2027-01-04T16:00:00Z'))
})
afterEach(async () => {
  await handle.drop()
})

function fixedFine(): Promise<string> {
  return dailyFine(handle.db, fined, staff, {
    amountCents: 10000,
    perDayCents: 0,
    accruesFrom: '2027-01-29',
  })
}

describe('the fine due on a past recording date', () => {
  it('counts a payment made after that date as still due on it', async () => {
    const fineId = await fixedFine()
    const paid = await handle.db.transaction((tx) =>
      postEntry(
        tx,
        {
          entryType: 'payment',
          method: 'cash',
          amountCents: 10000,
          postedAt: new Date('2027-03-05T15:00:00Z'),
          payerName: 'Pat Owner',
          actor: { kind: 'user', userId: staff.userId },
          allocations: [{ targetKind: 'fine', fineId, amountCents: 10000 }],
        },
        signal,
      ),
    )
    expect(paid.ok).toBe(true)
    expect(await caseFineDueCents(handle.db, fined.id, RECORDED_ON)).toBe(10000)
  })

  it('leaves out a fine imposed after that date', async () => {
    const fineId = await fixedFine()
    await handle.db
      .update(enforcementFines)
      .set({ imposedOn: '2027-04-01' })
      .where(eq(enforcementFines.id, fineId))
    expect(await caseFineDueCents(handle.db, fined.id, RECORDED_ON)).toBe(0)
  })
})
