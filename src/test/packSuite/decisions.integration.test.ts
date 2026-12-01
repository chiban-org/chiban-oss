import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb } from '@/test/db'
import { useSuiteClock } from '@/test/packSuite/clock'
import { windowShown } from '@/test/packSuite/coverage'
import { decisionPin } from '@/test/packSuite/decisions'
import { expectPin } from '@/test/packSuite/pins'
import { suiteCases } from '@/test/packSuite/suitePacks'
import { suiteWorld } from '@/test/packSuite/world'

useSuiteClock()

const MUST_SHOW: Readonly<Record<string, readonly string[]>> = {
  'variance approved': ['within 30 days after the vote (RSA 677:2)'],
}

describe.each(suiteCases())('decisions under %s', (id, suite) => {
  const pins = new Map<string, string>()

  beforeAll(async () => {
    for (const c of suite.scenarios.decisions) {
      const handle = await makeTestDb()
      try {
        pins.set(c.label, await decisionPin(handle.db, await suiteWorld(handle.db, suite), c))
      } finally {
        setActivePackForTest(null)
        await handle.drop()
      }
    }
  }, 600_000)

  afterAll(() => {
    setActivePackForTest(null)
  })

  for (const c of suite.scenarios.decisions) {
    it(`pins documents, delivery and appeal windows: ${c.label}`, async () => {
      const text = pins.get(c.label)
      if (text === undefined) throw new Error(`no pin built for ${c.label}`)
      if (suite.scenarios.packId === 'nh') {
        for (const shown of MUST_SHOW[c.label] ?? []) expect(text).toContain(shown)
      }
      await expectPin(id, 'decisions', text, c.label)
    })
  }

  it('shows every appeal window the fixture routes to decisions', () => {
    const all = [...pins.values()].join('\n')
    const missing = suite.scenarios.windowsShownBy.decisions.filter(
      (key) => !windowShown(all, suite.pack, key),
    )
    expect(missing).toEqual([])
  })
})
