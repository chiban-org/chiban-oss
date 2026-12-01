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

const OPERATION_OF_LAW_PACKS = ['me']

describe.each(
  suiteCases().filter(([, suite]) => OPERATION_OF_LAW_PACKS.includes(suite.scenarios.packId)),
)('operation of law under %s', (id, suite) => {
  it('pins what staff and the applicant see when the decision clock runs out with and without a written notice', async () => {
    await selectSuitePack(suite)
    const { OPERATION_OF_LAW_PLANS, operationOfLawPins } = await import(
      '@/test/packSuite/operationOfLaw'
    )
    const { suiteGateLines, suiteWorld } = await import('@/test/packSuite/world')
    const world = await suiteWorld(handle.db, suite)
    const plan = OPERATION_OF_LAW_PLANS.get(suite.scenarios.packId)
    if (plan === undefined) throw new Error('no operation of law plan')
    const pins = await operationOfLawPins(handle.db, world, plan)
    const gates = suiteGateLines(world)
    expect(gates.registered).toEqual(gates.expected)
    for (const pin of pins) await expectPin(id, 'operationOfLaw', pin.text, pin.label)
    expectPinSet(
      id,
      'operationOfLaw',
      pins.map((pin) => pin.label),
    )
  })
})
