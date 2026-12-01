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

const CERTIFYING_PACKS = ['nh']

describe.each(
  suiteCases().filter(([, suite]) => CERTIFYING_PACKS.includes(suite.scenarios.packId)),
)('selectmen certification under %s', (id, suite) => {
  it('pins the application, board panel, activity and appeal windows after each certification outcome', async () => {
    await selectSuitePack(suite)
    const { CERTIFICATION_PLANS, certificationPins } = await import(
      '@/test/packSuite/certification'
    )
    const { suiteGateLines, suiteWorld } = await import('@/test/packSuite/world')
    const world = await suiteWorld(handle.db, suite)
    const plan = CERTIFICATION_PLANS.get(suite.scenarios.packId)
    if (plan === undefined) throw new Error('no certification plan')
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
