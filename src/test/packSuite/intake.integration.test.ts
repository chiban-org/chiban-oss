import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeTestDb, type TestDb } from '@/test/db'
import { useSuiteClock } from '@/test/packSuite/clock'
import { expectPin, expectPinSet } from '@/test/packSuite/pins'
import { releaseSuitePack, selectSuitePack } from '@/test/packSuite/selectPack'
import { suiteCases } from '@/test/packSuite/suitePacks'

useSuiteClock()
let handle: TestDb
beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  await releaseSuitePack()
  await handle.drop()
})

const PENDING_COPY: Readonly<Record<string, string>> = {
  nh: 'The application has not been marked complete, so the decision clock has not started.',
  me: 'The decision deadline already runs from filing',
  xx: 'The application has not been marked complete, so the decision clock has not started.',
}

describe.each(suiteCases())('intake under %s', (id, suite) => {
  it('pins state, clocks and completeness copy from filing through completeness for each start date', async () => {
    await selectSuitePack(suite)
    const { intakePin } = await import('@/test/packSuite/intake')
    const { suiteGateLines, suiteWorld } = await import('@/test/packSuite/world')
    const world = await suiteWorld(handle.db, suite)
    const text = await intakePin(handle.db, world)
    const gates = suiteGateLines(world)
    expect(gates.registered).toEqual(gates.expected)
    expect(text).toContain(PENDING_COPY[suite.scenarios.packId])
    await expectPin(id, 'intake', text)
    expectPinSet(id, 'intake', [undefined])
  })
})
