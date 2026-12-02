import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeTestDb, type TestDb } from '@/test/db'
import { useSuiteClock } from '@/test/packSuite/clock'
import { OPERATION_OF_LAW_PLANS } from '@/test/packSuite/operationOfLawCases'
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
  suiteCasesWith(OPERATION_OF_LAW_PLANS),
)('operation of law under %s', (id, suite, plan) => {
  it('pins what staff and the applicant see when the decision clock runs out with and without a written notice', async () => {
    await selectSuitePack(suite)
    const { operationOfLawPins } = await import('@/test/packSuite/operationOfLaw')
    const { suiteGateLines, suiteWorld } = await import('@/test/packSuite/world')
    const world = await suiteWorld(handle.db, suite)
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
