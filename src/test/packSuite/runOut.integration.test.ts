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

const MUST_SHOW = new Map<string, readonly string[]>([
  ['nh', ['| 2027-06-18 | 2027-06-18 |', '| 2027-07-18 | 2027-07-18 |']],
  ['me', ['Refused by operation of law']],
])

describe.each(suiteCases())('deadlines run out under %s', (id, suite) => {
  it('pins what each deadline does when it passes unanswered', async () => {
    await selectSuitePack(suite)
    const { runOutPin } = await import('@/test/packSuite/runOut')
    const { suiteGateLines, suiteWorld } = await import('@/test/packSuite/world')
    const { routeOf, rulesNeedingCoverage } = await import('@/test/packSuite/coverage')
    const { withPackForTest } = await import('@/features/packs/registry')
    const world = await suiteWorld(handle.db, suite)
    const result = await runOutPin(handle.db, world)
    const gates = suiteGateLines(world)
    expect(gates.registered).toEqual(gates.expected)
    for (const shown of MUST_SHOW.get(suite.scenarios.packId) ?? [])
      expect(result.text).toContain(shown)
    for (const each of result.cases) await expectPin(id, 'runOut', each.text, each.label)
    expectPinSet(
      id,
      'runOut',
      result.cases.map((each) => each.label),
    )
    const required = withPackForTest(suite.pack, () =>
      rulesNeedingCoverage(suite).filter((key) => routeOf(suite, key) === 'run_out'),
    )
    expect(required.filter((key) => !result.startedRuleKeys.includes(key))).toEqual([])
  })
})
