import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { useSuiteClock } from '@/test/packSuite/clock'
import { noticePin } from '@/test/packSuite/notices'
import { expectPin } from '@/test/packSuite/pins'
import { suiteCases } from '@/test/packSuite/suitePacks'
import { suiteWorld } from '@/test/packSuite/world'

useSuiteClock()
let handle: TestDb
beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const MUST_SHOW: Readonly<Record<string, readonly string[]>> = {
  'site plan near water with regional impact': ['NH Department of Environmental Services'],
  'subdivision in a source water area': [
    '| 2027-04-01 |',
    '| 2027-03-09 |',
    'Public water supplier',
  ],
}

describe.each(suiteCases())('notices under %s', (id, suite) => {
  for (const c of suite.scenarios.notices) {
    it(`pins recipients, channels and lead dates: ${c.label}`, async () => {
      const text = await noticePin(handle.db, await suiteWorld(handle.db, suite), c)
      for (const shown of MUST_SHOW[c.label] ?? []) expect(text).toContain(shown)
      await expectPin(id, 'notices', text, c.label)
    })
  }
})
