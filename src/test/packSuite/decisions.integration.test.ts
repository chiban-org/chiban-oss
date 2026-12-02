import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { makeTestDb } from '@/test/db'
import { useSuiteClock } from '@/test/packSuite/clock'
import { DECISION_MUST_SHOW } from '@/test/packSuite/packExpectations'
import { requiredPackEntry } from '@/test/packSuite/perPack'
import { expectPin, expectPinSet } from '@/test/packSuite/pins'
import { releaseSuitePack, selectSuitePack } from '@/test/packSuite/selectPack'
import { suiteCases } from '@/test/packSuite/suitePacks'

useSuiteClock()

interface BuiltDecision {
  readonly text: string
  readonly gates: { expected: string[]; registered: string[] }
}

describe.each(suiteCases())('decisions under %s', (id, suite) => {
  const built = new Map<string, BuiltDecision>()
  let windowsMissing: string[] = []

  beforeAll(async () => {
    for (const c of suite.scenarios.decisions) {
      const handle = await makeTestDb()
      try {
        await selectSuitePack(suite)
        const { decisionPin } = await import('@/test/packSuite/decisions')
        const { suiteGateLines, suiteWorld } = await import('@/test/packSuite/world')
        const world = await suiteWorld(handle.db, suite)
        const text = await decisionPin(handle.db, world, c)
        built.set(c.label, { text, gates: suiteGateLines(world) })
      } finally {
        await releaseSuitePack()
        await handle.drop()
      }
    }
    const { windowShown } = await import('@/test/packSuite/coverage')
    const all = [...built.values()].map((each) => each.text).join('\n')
    windowsMissing = suite.scenarios.windowsShownBy.decisions.filter(
      (key) => !windowShown(all, suite.pack, key),
    )
  }, 600_000)

  afterAll(async () => {
    await releaseSuitePack()
  })

  for (const c of suite.scenarios.decisions) {
    it(`pins documents, delivery and appeal windows: ${c.label}`, async () => {
      const decision = built.get(c.label)
      if (decision === undefined) throw new Error(`no pin built for ${c.label}`)
      expect(decision.gates.registered).toEqual(decision.gates.expected)
      const mustShow = requiredPackEntry(DECISION_MUST_SHOW, suite.scenarios.packId)
      for (const shown of mustShow[c.label] ?? []) expect(decision.text).toContain(shown)
      await expectPin(id, 'decisions', decision.text, c.label)
    })
  }

  it('has a case for every recorded decisions pin', () => {
    expectPinSet(id, 'decisions', [...built.keys()])
  })

  it('shows every appeal window the fixture routes to decisions', () => {
    expect(windowsMissing).toEqual([])
  })
})
