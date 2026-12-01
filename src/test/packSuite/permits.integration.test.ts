import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeTestDb, type TestDb } from '@/test/db'
import { useSuiteClock } from '@/test/packSuite/clock'
import { suiteCases } from '@/test/packSuite/suitePacks'

useSuiteClock()

let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  const { setActivePackForTest } = await import('@/features/packs/registry')
  setActivePackForTest(null)
  await handle.drop()
})

describe.each(suiteCases())('permits under %s', (id, suite) => {
  it('pins the staff decision, decision notice, permit text, lapse clock and expiry', async () => {
    vi.resetModules()
    const { permitPin } = await import('@/test/packSuite/permits')
    const { suiteWorld } = await import('@/test/packSuite/world')
    const { windowShown } = await import('@/test/packSuite/coverage')
    const { expectPin } = await import('@/test/packSuite/pins')
    const text = await permitPin(handle.db, await suiteWorld(handle.db, suite))
    await expectPin(id, 'permits', text)
    const missing = suite.scenarios.windowsShownBy.permit.filter(
      (key) => !windowShown(text, suite.pack, key),
    )
    expect(missing).toEqual([])
  })
})
