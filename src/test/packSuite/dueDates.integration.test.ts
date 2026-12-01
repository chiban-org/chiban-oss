import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { useSuiteClock } from '@/test/packSuite/clock'
import { dueDatePins } from '@/test/packSuite/dueDates'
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

describe.each(suiteCases())('due dates under %s', (id, suite) => {
  it('pins the due date of every clock rule for periods ending on closed and open days', async () => {
    const pins = await dueDatePins(handle.db, await suiteWorld(handle.db, suite))
    const all = pins.map((p) => p.text).join('\n')
    if (suite.scenarios.packId === 'nh')
      expect(all).toContain('| 2027-07-06 | 2027-07-06 | 2027-07-05 |')
    for (const pin of pins) await expectPin(id, 'dueDates', pin.text, pin.caseLabel)
  })
})
