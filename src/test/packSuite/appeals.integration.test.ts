import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeTestDb, type TestDb } from '@/test/db'
import { APPEAL_FILING_CASES } from '@/test/packSuite/appealCases'
import { useSuiteClock } from '@/test/packSuite/clock'
import { suiteCasesWith } from '@/test/packSuite/perPack'
import { expectPin, expectPinSet, renderPin } from '@/test/packSuite/pins'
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
  suiteCasesWith(APPEAL_FILING_CASES),
)('appeal windows reached by filing under %s', (id, suite, cases) => {
  for (const c of cases) {
    it(`pins the graph before and after each filing: ${c.label}`, async () => {
      await selectSuitePack(suite)
      const { appealFilingPin } = await import('@/test/packSuite/appeals')
      const { suiteGateLines, suiteWorld } = await import('@/test/packSuite/world')
      const world = await suiteWorld(handle.db, suite)
      const text = renderPin(await appealFilingPin(handle.db, world, c))
      const gates = suiteGateLines(world)
      expect(gates.registered).toEqual(gates.expected)
      await expectPin(id, 'appeals', text, c.label)
    })
  }

  it('has a case for every recorded appeals pin', () => {
    expectPinSet(
      id,
      'appeals',
      cases.map((c) => c.label),
    )
  })
})
