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

describe.each(suiteCases())('permits under %s', (id, suite) => {
  it('pins the staff decision, decision notice, permit text, lapse clock and expiry', async () => {
    await selectSuitePack(suite)
    const { permitPin } = await import('@/test/packSuite/permits')
    const { suiteGateLines, suiteWorld } = await import('@/test/packSuite/world')
    const { windowShown } = await import('@/test/packSuite/coverage')
    const world = await suiteWorld(handle.db, suite)
    const text = await permitPin(handle.db, world)
    const gates = suiteGateLines(world)
    expect(gates.registered).toEqual(gates.expected)
    await expectPin(id, 'permits', text)
    expectPinSet(id, 'permits', [undefined])
    const missing = suite.scenarios.windowsShownBy.permit.filter(
      (key) => !windowShown(text, suite.pack, key),
    )
    expect(missing).toEqual([])
  })
})
