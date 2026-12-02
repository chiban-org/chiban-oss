import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeTestDb, type TestDb } from '@/test/db'
import { useSuiteClock } from '@/test/packSuite/clock'
import { HOLIDAY_PROBES } from '@/test/packSuite/holidayProbes'
import { DUE_DATE_MUST_SHOW } from '@/test/packSuite/packExpectations'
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

describe.each(suiteCases())('due dates under %s', (id, suite) => {
  it('pins the due date of every clock rule for periods ending on closed and open days', async () => {
    await selectSuitePack(suite)
    const { dueDatePins } = await import('@/test/packSuite/dueDates')
    const { suiteGateLines, suiteWorld } = await import('@/test/packSuite/world')
    const world = await suiteWorld(handle.db, suite)
    const pins = await dueDatePins(handle.db, world)
    const gates = suiteGateLines(world)
    expect(gates.registered).toEqual(gates.expected)
    const all = pins.map((p) => p.text).join('\n')
    for (const shown of requiredPackEntry(DUE_DATE_MUST_SHOW, suite.scenarios.packId))
      expect(all).toContain(shown)
    for (const pin of pins) await expectPin(id, 'dueDates', pin.text, pin.caseLabel)
    expectPinSet(
      id,
      'dueDates',
      pins.map((pin) => pin.caseLabel),
    )
  })
})

describe.each(suiteCasesWith(HOLIDAY_PROBES))('holiday probes under %s', (id, suite, probes) => {
  it('pins due dates for periods ending on a holiday that falls on a weekday only in the probe year', async () => {
    await selectSuitePack(suite)
    const { holidayProbePins } = await import('@/test/packSuite/dueDates')
    const { suiteGateLines, suiteWorld } = await import('@/test/packSuite/world')
    const world = await suiteWorld(handle.db, suite)
    const pins = await holidayProbePins(handle.db, world, probes)
    const gates = suiteGateLines(world)
    expect(gates.registered).toEqual(gates.expected)
    for (const pin of pins) await expectPin(id, 'dueDatesProbe', pin.text, pin.caseLabel)
    expectPinSet(
      id,
      'dueDatesProbe',
      pins.map((pin) => pin.caseLabel),
    )
  })
})
