import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeTestDb, type TestDb } from '@/test/db'
import { useSuiteClock } from '@/test/packSuite/clock'
import { ENFORCEMENT_MUST_SHOW } from '@/test/packSuite/packExpectations'
import { PENDING_SCENARIOS } from '@/test/packSuite/pendingScenarios'
import { packEntry, requiredPackEntry } from '@/test/packSuite/perPack'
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

describe.each(suiteCases())('enforcement under %s', (id, suite) => {
  for (const c of suite.scenarios.enforcement) {
    it(`pins next steps, the order or notice and the penalty display: ${c.label}`, async () => {
      await selectSuitePack(suite)
      const { enforcementPin } = await import('@/test/packSuite/enforcement')
      const { suiteGateLines, suiteWorld } = await import('@/test/packSuite/world')
      const world = await suiteWorld(handle.db, suite)
      const text = await enforcementPin(handle.db, world, c)
      const gates = suiteGateLines(world)
      expect(gates.registered).toEqual(gates.expected)
      for (const shown of requiredPackEntry(ENFORCEMENT_MUST_SHOW, suite.scenarios.packId)[
        c.label
      ] ?? [])
        expect(text).toContain(shown)
      await expectPin(id, 'enforcement', text, c.label)
    })
  }

  it('has a case for every recorded enforcement pin', () => {
    expectPinSet(
      id,
      'enforcement',
      suite.scenarios.enforcement.map((c) => c.label),
      packEntry(PENDING_SCENARIOS, suite.scenarios.packId)?.includes('enforcement') ?? false,
    )
  })
})
