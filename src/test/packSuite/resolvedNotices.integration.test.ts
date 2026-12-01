import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeTestDb, type TestDb } from '@/test/db'
import { useSuiteClock } from '@/test/packSuite/clock'
import { expectPin, expectPinSet } from '@/test/packSuite/pins'
import { RESOLVED_NOTICE_CASES } from '@/test/packSuite/resolvedNoticeCases'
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

describe.each(
  suiteCases().filter(([, suite]) => RESOLVED_NOTICE_CASES.has(suite.scenarios.packId)),
)('recipients the pack resolves under %s', (id, suite) => {
  const cases = RESOLVED_NOTICE_CASES.get(suite.scenarios.packId) ?? []
  for (const c of cases) {
    it(`pins the notices to the people the pack finds: ${c.label}`, async () => {
      await selectSuitePack(suite)
      const { noticePin } = await import('@/test/packSuite/notices')
      const { suiteGateLines, suiteWorld } = await import('@/test/packSuite/world')
      const world = await suiteWorld(handle.db, suite)
      const text = await noticePin(handle.db, world, c.board, c.source)
      const gates = suiteGateLines(world)
      expect(gates.registered).toEqual(gates.expected)
      for (const shown of c.shown) expect(text).toContain(shown)
      for (const absent of c.absent) expect(text).not.toContain(absent)
      await expectPin(id, 'resolvedNotices', text, c.label)
    })
  }

  it('has a case for every recorded resolvedNotices pin', () => {
    expectPinSet(
      id,
      'resolvedNotices',
      cases.map((c) => c.label),
    )
  })
})
