import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeTestDb, type TestDb } from '@/test/db'
import { useSuiteClock } from '@/test/packSuite/clock'
import { ENFORCEMENT_APPEAL_CASES } from '@/test/packSuite/enforcementAppealCases'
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

const MUST_SHOW = [
  'Enforcement stayed by appeal to the ZBA filed March 5, 2027',
  'Wait for the ZBA decision',
]

describe.each(
  suiteCasesWith(ENFORCEMENT_APPEAL_CASES),
)('enforcement appeals under %s', (id, suite, cases) => {
  for (const c of cases) {
    it(`pins the plan, the stay wording and the board named: ${c.label}`, async () => {
      await selectSuitePack(suite)
      const { enforcementAppealPin } = await import('@/test/packSuite/enforcementAppeals')
      const { suiteGateLines, suiteWorld } = await import('@/test/packSuite/world')
      const world = await suiteWorld(handle.db, suite)
      const text = await enforcementAppealPin(handle.db, world, c)
      const gates = suiteGateLines(world)
      expect(gates.registered).toEqual(gates.expected)
      for (const shown of MUST_SHOW) expect(text).toContain(shown)
      await expectPin(id, 'enforcementAppeals', text, c.label)
    })
  }

  it('has a case for every recorded enforcementAppeals pin', () => {
    expectPinSet(
      id,
      'enforcementAppeals',
      cases.map((c) => c.label),
    )
  })
})
