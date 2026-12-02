import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeTestDb, type TestDb } from '@/test/db'
import { useSuiteClock } from '@/test/packSuite/clock'
import { LOCAL_OPTIONS } from '@/test/packSuite/localOptionsCases'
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

const OPTION_PACKS = suiteCasesWith(LOCAL_OPTIONS)

describe.each(OPTION_PACKS)('building program settings under %s', (id, suite, plan) => {
  it('pins what Settings shows for the building program and what publishing it says', async () => {
    await selectSuitePack(suite)
    const { settingsPin } = await import('@/test/packSuite/localOptions')
    const { suiteGateLines, suiteWorld } = await import('@/test/packSuite/world')
    const world = await suiteWorld(handle.db, suite)
    const text = await settingsPin(handle.db, world, plan)
    const gates = suiteGateLines(world)
    expect(gates.registered).toEqual(gates.expected)
    await expectPin(id, 'buildingProgramSettings', text)
    expectPinSet(id, 'buildingProgramSettings', [undefined])
  })
})

const CHANGE_CASES = OPTION_PACKS.flatMap(([id, suite, plan]) =>
  plan.cases.map((each) => [id, suite, each] as const),
)

describe.each(CHANGE_CASES)('building program changes under %s', (id, suite, each) => {
  it(`pins intake and the filed application when ${each.label}`, async () => {
    await selectSuitePack(suite)
    const { localOptionPin } = await import('@/test/packSuite/localOptions')
    const { suiteGateLines, suiteWorld } = await import('@/test/packSuite/world')
    const world = await suiteWorld(handle.db, suite)
    const text = await localOptionPin(handle.db, world, each)
    const gates = suiteGateLines(world)
    expect(gates.registered).toEqual(gates.expected)
    await expectPin(id, 'buildingProgramChanges', text, each.label)
  })
})

describe.each(OPTION_PACKS)('building program change pins under %s', (id, _suite, plan) => {
  it('has a pin for every planned change and no other', () => {
    const labels = plan.cases.map((c) => c.label)
    if (labels.length > 0) expectPinSet(id, 'buildingProgramChanges', labels)
  })
})
