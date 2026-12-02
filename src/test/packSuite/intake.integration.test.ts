import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeTestDb, type TestDb } from '@/test/db'
import { useSuiteClock } from '@/test/packSuite/clock'
import { INTAKE_BRANCHES } from '@/test/packSuite/intakeBranchCases'
import { PENDING_COPY } from '@/test/packSuite/packExpectations'
import { requiredPackEntry, suiteCasesWith } from '@/test/packSuite/perPack'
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

describe.each(suiteCases())('intake under %s', (id, suite) => {
  it('pins state, clocks and completeness copy from filing through completeness for each start date', async () => {
    await selectSuitePack(suite)
    const { intakePin } = await import('@/test/packSuite/intake')
    const { suiteGateLines, suiteWorld } = await import('@/test/packSuite/world')
    const world = await suiteWorld(handle.db, suite)
    const text = await intakePin(handle.db, world)
    const gates = suiteGateLines(world)
    expect(gates.registered).toEqual(gates.expected)
    expect(text).toContain(requiredPackEntry(PENDING_COPY, suite.scenarios.packId))
    await expectPin(id, 'intake', text)
    expectPinSet(id, 'intake', [undefined])
  })
})

describe.each(suiteCasesWith(INTAKE_BRANCHES))('intake branches under %s', (id, suite, cases) => {
  it('pins the building deadline for each nonresidential and residential size branch', async () => {
    await selectSuitePack(suite)
    const { intakeBranchPins } = await import('@/test/packSuite/intake')
    const { suiteGateLines, suiteWorld } = await import('@/test/packSuite/world')
    const world = await suiteWorld(handle.db, suite)
    const pins = await intakeBranchPins(handle.db, world, cases)
    const gates = suiteGateLines(world)
    expect(gates.registered).toEqual(gates.expected)
    for (const pin of pins) await expectPin(id, 'intakeBranches', pin.text, pin.label)
    expectPinSet(
      id,
      'intakeBranches',
      pins.map((pin) => pin.label),
    )
  })
})
