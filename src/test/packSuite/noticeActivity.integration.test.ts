import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeTestDb, type TestDb } from '@/test/db'
import { useSuiteClock } from '@/test/packSuite/clock'
import { NOTICE_ACTIVITY } from '@/test/packSuite/packExpectations'
import { suiteCasesWith } from '@/test/packSuite/perPack'
import { expectPin } from '@/test/packSuite/pins'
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
  suiteCasesWith(NOTICE_ACTIVITY),
)('determination activity under %s', (id, suite, activity) => {
  it('pins the determination line in the staff activity feed', async () => {
    const c = suite.scenarios.notices.find((n) => n.label === activity.caseLabel)
    expect(c).toBeDefined()
    if (c === undefined) return
    await selectSuitePack(suite)
    const { noticeActivityPin } = await import('@/test/packSuite/notices')
    const { suiteWorld } = await import('@/test/packSuite/world')
    const world = await suiteWorld(handle.db, suite)
    const text = await noticeActivityPin(handle.db, world, c)
    expect(text).toContain(activity.shows)
    await expectPin(id, 'noticeActivity', text, c.label)
  })
})
