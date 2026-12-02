import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeTestDb, type TestDb } from '@/test/db'
import { CERTIFICATION_PLANS } from '@/test/packSuite/certificationCases'
import { useSuiteClock } from '@/test/packSuite/clock'
import { suiteCasesWith } from '@/test/packSuite/perPack'
import { expectPin, expectPinSet } from '@/test/packSuite/pins'
import { releaseSuitePack, selectSuitePack } from '@/test/packSuite/selectPack'

useSuiteClock()
let handle: TestDb
beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  await releaseSuitePack()
  await handle.drop()
})

describe.each(
  suiteCasesWith(CERTIFICATION_PLANS),
)('selectmen certification under %s', (id, suite, plan) => {
  it('pins the application, board panel, activity and appeal windows after each certification outcome', async () => {
    await selectSuitePack(suite)
    const { certificationPins } = await import('@/test/packSuite/certification')
    const { suiteGateLines, suiteWorld } = await import('@/test/packSuite/world')
    const world = await suiteWorld(handle.db, suite)
    const pins = await certificationPins(handle.db, world, plan)
    const gates = suiteGateLines(world)
    expect(gates.registered).toEqual(gates.expected)
    for (const pin of pins) await expectPin(id, 'certification', pin.text, pin.label)
    expectPinSet(
      id,
      'certification',
      pins.map((pin) => pin.label),
    )
  })
})
