import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { enforcementFines } from '@/db/schema'
import { enterDefaultFinalOrders } from '@/features/citations/defaultOrders'
import { recordCitationResponse } from '@/features/citations/responses'
import { recordCounterPayment } from '@/features/counter/counterPayment'
import { setActivePackForTest } from '@/features/packs/registry'
import { type CitationWorld, citationWorld, issuedCitation } from '@/test/citationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled, heldBeforeCommit } from '@/test/lockWait'
import { makeTestStore } from '@/test/objectStore'
import { XX_CITATION } from '@/test/packs/xx/citation'
import type { CivilDate } from '@/types/civilDate'
import { err } from '@/types/result'

const signal = new AbortController().signal
const LATER = new Date('2027-03-20T17:00:00Z')
let handle: TestDb
let w: CitationWorld
let caseId = ''
let citationId = ''

beforeEach(async () => {
  setActivePackForTest(XX_CITATION)
  handle = await makeTestDb()
  const { store } = await makeTestStore()
  w = await citationWorld(handle.db)
  ;({ caseId, citationId } = await issuedCitation(handle.db, store, w))
  await handle.db.transaction((tx) =>
    enterDefaultFinalOrders(tx, '2027-03-13' as CivilDate, signal),
  )
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a timely response entered while a cashier posts against the default fine', () => {
  it('waits for the payment and refuses with default_fine_paid', async () => {
    const [fine] = await handle.db
      .select()
      .from(enforcementFines)
      .where(eq(enforcementFines.caseId, caseId))
    if (fine === undefined) throw new Error('no fine')
    const gate = heldBeforeCommit(handle.db)
    const payment = recordCounterPayment(
      gate.db,
      w.finance,
      {
        method: 'cash',
        amountCents: 1000,
        payerName: 'Robin Renter',
        allocations: [{ targetKind: 'fine', fineId: fine.id, amountCents: 1000 }],
      },
      signal,
      LATER,
    )
    await Promise.race([gate.written, payment])
    const response = recordCitationResponse(
      handle.db,
      w.staff,
      { citationId, kind: 'hearing_requested', receivedOn: '2027-03-11' as CivilDate },
      signal,
      LATER,
    )
    const waited = await blockedOrSettled(handle.db, response)
    gate.commit()
    expect((await payment).ok).toBe(true)
    expect(waited).toBe('blocked')
    expect(await response).toEqual(err('default_fine_paid'))
  })
})
