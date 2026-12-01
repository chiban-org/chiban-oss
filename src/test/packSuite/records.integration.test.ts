import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { useSuiteClock } from '@/test/packSuite/clock'
import { expectPin } from '@/test/packSuite/pins'
import { recordsPin } from '@/test/packSuite/records'
import { suiteCases } from '@/test/packSuite/suitePacks'
import { suiteWorld } from '@/test/packSuite/world'

useSuiteClock()

const MUST_SHOW: ReadonlyMap<string, readonly string[]> = new Map([
  ['nh', ['RK-2026-0001', 'RK-2026-0002', 'Response by']],
  [
    'me',
    [
      'FOAA-2026-0001',
      'FOAA-2026-0002',
      'Estimated response date (a good faith, nonbinding estimate)',
    ],
  ],
  ['xx', ['VR-2026-0001', 'VR-2026-0002']],
])

let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe.each(suiteCases())('records requests under %s', (id, suite) => {
  it('pins numbers, response dates, statements and exemptions', async () => {
    const text = await recordsPin(handle.db, await suiteWorld(handle.db, suite))
    for (const shown of MUST_SHOW.get(suite.scenarios.packId) ?? []) {
      expect(text.replace(/\s+/g, ' ')).toContain(shown)
    }
    await expectPin(id, 'records', text)
  })
})
