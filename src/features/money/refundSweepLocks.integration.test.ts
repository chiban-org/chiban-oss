import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { refundSettlements } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { runVocabularySweeps } from '@/features/lifecycle/vocabulary/sweeps'
import { setActivePackForTest } from '@/features/packs/registry'
import { closureLockFirst } from '@/test/caseLockRace'
import { makeTestDb, type TestDb } from '@/test/db'
import { move, openSiteReview } from '@/test/lifecycleFixtures'
import { setupExtensionWorld } from '@/test/packs/xx/vocabulary/clockExtensionsWorld'
import { xxRefundPack } from '@/test/packs/xx/vocabulary/refunds'
import type { CivilDate } from '@/types/civilDate'
import { ok } from '@/types/result'

const signal = new AbortController().signal

let handle: TestDb
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  const world = await setupExtensionWorld(handle.db, xxRefundPack('elapsed_while_open'))
  ref = await openSiteReview(handle.db, world, '2027-01-04')
  await move(handle.db, world, ref, 'take_up', {}, '2027-01-15')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the refund sweep takes the closure lock first', () => {
  it('waits for an office closure edit, then settles once', async () => {
    const race = await closureLockFirst(handle.db, ref, async () =>
      ok(await runVocabularySweeps(handle.db, '2027-02-16' as CivilDate, signal)),
    )
    expect({ waited: race.waited, free: race.free }).toEqual({ waited: 'blocked', free: true })
    expect(race.result).toEqual({ ok: true, value: { failures: [] } })
    const rows = await handle.db
      .select()
      .from(refundSettlements)
      .where(eq(refundSettlements.caseId, ref.id))
    expect(rows.map((r) => [r.settledOn, r.reducedCents])).toEqual([['2027-02-16', 5000]])
  })
})
