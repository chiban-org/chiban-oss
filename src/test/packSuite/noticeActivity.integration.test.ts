import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeTestDb, type TestDb } from '@/test/db'
import { useSuiteClock } from '@/test/packSuite/clock'
import { expectPin } from '@/test/packSuite/pins'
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

const SOURCE_WATER_CASE = 'subdivision in a source water area'

describe.each(
  suiteCases().filter(([id]) => id === 'me'),
)('determination activity under %s', (id, suite) => {
  it('pins the source water line in the staff activity feed', async () => {
    const c = suite.scenarios.notices.find((n) => n.label === SOURCE_WATER_CASE)
    expect(c).toBeDefined()
    if (c === undefined) return
    await selectSuitePack(suite)
    const { noticeActivityPin } = await import('@/test/packSuite/notices')
    const { suiteWorld } = await import('@/test/packSuite/world')
    const world = await suiteWorld(handle.db, suite)
    const text = await noticeActivityPin(handle.db, world, c)
    expect(text).toContain('Recorded the source water protection area determination')
    await expectPin(id, 'noticeActivity', text, c.label)
  })
})
