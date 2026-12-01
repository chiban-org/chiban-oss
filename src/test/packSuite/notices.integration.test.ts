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

const MUST_SHOW: Readonly<Record<string, readonly string[]>> = {
  'site plan near water with regional impact': ['NH Department of Environmental Services'],
  'subdivision in a source water area': [
    '| 2027-04-01 |',
    '| 2027-03-09 |',
    'Public water supplier',
  ],
}

describe.each(suiteCases())('notices under %s', (id, suite) => {
  for (const c of suite.scenarios.notices) {
    it(`pins recipients, channels and lead dates: ${c.label}`, async () => {
      await selectSuitePack(suite)
      const { noticePin } = await import('@/test/packSuite/notices')
      const { suiteGateLines, suiteWorld } = await import('@/test/packSuite/world')
      const world = await suiteWorld(handle.db, suite)
      const text = await noticePin(handle.db, world, c)
      const gates = suiteGateLines(world)
      expect(gates.registered).toEqual(gates.expected)
      for (const shown of MUST_SHOW[c.label] ?? []) expect(text).toContain(shown)
      await expectPin(id, 'notices', text, c.label)
    })
  }

  it('has a case for every recorded notices pin', () => {
    expectPinSet(
      id,
      'notices',
      suite.scenarios.notices.map((c) => c.label),
    )
  })
})
