import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeTestDb, type TestDb } from '@/test/db'
import { useSuiteClock } from '@/test/packSuite/clock'
import { MAP_AMENDMENT_PLANS } from '@/test/packSuite/mapAmendmentCases'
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

describe.each(suiteCasesWith(MAP_AMENDMENT_PLANS))('map amendments under %s', (id, suite, plan) => {
  it('pins what staff and the applicant see after the council acts, after the council stays silent, and after a forward without a recommendation', async () => {
    await selectSuitePack(suite)
    const { mapAmendmentPins } = await import('@/test/packSuite/mapAmendments')
    const { suiteGateLines, suiteWorld } = await import('@/test/packSuite/world')
    const world = await suiteWorld(handle.db, suite)
    const pins = await mapAmendmentPins(handle.db, world, plan)
    const gates = suiteGateLines(world)
    expect(gates.registered).toEqual(gates.expected)
    for (const pin of pins) await expectPin(id, 'mapAmendments', pin.text, pin.label)
    expectPinSet(
      id,
      'mapAmendments',
      pins.map((pin) => pin.label),
    )
  })
})
