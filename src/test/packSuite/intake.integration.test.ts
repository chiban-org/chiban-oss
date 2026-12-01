import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { useSuiteClock } from '@/test/packSuite/clock'
import { intakePin } from '@/test/packSuite/intake'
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

const PENDING_COPY: Readonly<Record<string, string>> = {
  nh: 'The application has not been marked complete, so the decision clock has not started.',
  me: 'The decision deadline already runs from filing',
  xx: 'The application has not been marked complete, so the decision clock has not started.',
}

describe.each(suiteCases())('intake under %s', (id, suite) => {
  it('pins state, clocks and completeness copy from filing through completeness for each start date', async () => {
    const text = await intakePin(handle.db, await suiteWorld(handle.db, suite))
    expect(text).toContain(PENDING_COPY[suite.scenarios.packId])
    await expectPin(id, 'intake', text)
  })
})
