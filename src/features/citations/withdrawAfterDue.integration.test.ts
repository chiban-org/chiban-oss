import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { enterDefaultFinalOrders } from '@/features/citations/defaultOrders'
import { withdrawCitation } from '@/features/citations/responses'
import { setActivePackForTest } from '@/features/packs/registry'
import { type CitationWorld, citationWorld, issuedCitation } from '@/test/citationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { XX_CITATION } from '@/test/packs/xx/citation'
import type { CivilDate } from '@/types/civilDate'
import { err, ok } from '@/types/result'

const signal = new AbortController().signal
let handle: TestDb
let w: CitationWorld
let citationId = ''

beforeEach(async () => {
  setActivePackForTest(XX_CITATION)
  handle = await makeTestDb()
  const { store } = await makeTestStore()
  w = await citationWorld(handle.db)
  ;({ citationId } = await issuedCitation(handle.db, store, w))
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function withdraw(now: string) {
  return withdrawCitation(
    handle.db,
    w.staff,
    { citationId, reason: 'Issued in error.' },
    signal,
    new Date(now),
  )
}

describe('withdrawing a citation once the response day has passed', () => {
  it('refuses, because silence already made the citation a final order', async () => {
    expect(await withdraw('2027-03-13T15:00:00Z')).toEqual(err('final_order'))
    const sweep = await handle.db.transaction((tx) =>
      enterDefaultFinalOrders(tx, '2027-03-13' as CivilDate, signal),
    )
    expect(sweep).toEqual({ entered: [citationId], failures: [] })
  })

  it('still allows it on the last response day', async () => {
    expect(await withdraw('2027-03-12T15:00:00Z')).toEqual(ok(undefined))
  })
})
