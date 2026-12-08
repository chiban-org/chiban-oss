import { afterEach, beforeEach, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { citationWorld, issuedCitation } from '@/test/citationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { detailOn } from '@/test/packSuite/enforcement'
import { XX_CITATION } from '@/test/packs/xx/citation'
import type { CivilDate } from '@/types/civilDate'

let handle: TestDb

beforeEach(async () => {
  setActivePackForTest(XX_CITATION)
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

it('gives the case page a panel per citation, with its response clock and owned moves', async () => {
  const w = await citationWorld(handle.db)
  const { caseId } = await issuedCitation(handle.db, (await makeTestStore()).store, w)
  const detail = await detailOn(handle.db, w.staff, caseId, '2027-03-08' as CivilDate)
  const panel = detail.citation?.citations[0]?.panel
  expect(panel?.state).toMatchObject({
    key: 'issued',
    label: 'Issued, waiting for payment or a hearing request',
  })
  expect(panel?.clocks).toEqual([expect.objectContaining({ due: '2027-03-12' })])
  expect(panel?.moves.map((m) => [m.transitionKey, m.ownedBy !== undefined])).toEqual(
    panel?.moves.map((m) => [m.transitionKey, true]),
  )
  expect(panel?.moves.length).toBeGreaterThan(0)
})
