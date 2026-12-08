import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Actor } from '@/features/auth/actor'
import { postEntry } from '@/features/ledger/postEntry'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { setupEnforcementWorld } from '@/test/enforcementFixtures'
import { XX_FINES_PACK } from '@/test/packs/xx/vocabulary/finesPack'
import { dailyFine, fineCase } from '@/test/packs/xx/vocabulary/finesWorld'

const signal = new AbortController().signal
const at = (day: string) => new Date(`${day}T16:00:00Z`)

let handle: TestDb
let staff: Actor
let fineId: string

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(XX_FINES_PACK)
  staff = (await setupEnforcementWorld(handle.db)).staff
  const ref = await fineCase(handle.db, staff, at('2027-01-04'))
  fineId = await dailyFine(handle.db, ref, staff, { perDayCents: 2500, accruesFrom: '2027-02-01' })
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function payOn(day: string, amountCents: number) {
  return await handle.db.transaction((tx) =>
    postEntry(
      tx,
      {
        entryType: 'payment',
        method: 'cash',
        amountCents,
        postedAt: at(day),
        payerName: 'Pat Owner',
        actor: { kind: 'user', userId: staff.userId },
        allocations: [{ targetKind: 'fine', fineId, amountCents }],
      },
      signal,
    ),
  )
}

describe('a payment on a fine that accrues by day', () => {
  it('is checked against what accrued by the date the payment is posted', async () => {
    expect(await payOn('2027-02-10', 25001)).toEqual({ ok: false, error: 'over_allocated' })
    expect(await payOn('2027-02-10', 25000)).toMatchObject({ ok: true })
  })
})
