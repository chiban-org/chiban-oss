import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeTestDb, type TestDb } from '@/test/db'
import { useSuiteClock } from '@/test/packSuite/clock'
import { enforcementPin } from '@/test/packSuite/enforcement'
import { expectPin } from '@/test/packSuite/pins'
import { suiteCases } from '@/test/packSuite/suitePacks'
import { suiteWorld } from '@/test/packSuite/world'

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

const MUST_SHOW = new Map<string, ReadonlyMap<string, readonly string[]>>([
  ['nh', new Map([['zoning order served', ['## Plan on 2027-03-22']]])],
  ['me', new Map([['shoreland cure', ['## Plan on 2027-03-11', '2027-03-11']]])],
  ['xx', new Map([['zoning order served', ['## Plan on 2027-03-16']]])],
])

describe.each(suiteCases())('enforcement under %s', (id, suite) => {
  for (const c of suite.scenarios.enforcement) {
    it(`pins next steps, the order or notice and the penalty display: ${c.label}`, async () => {
      const text = await enforcementPin(handle.db, await suiteWorld(handle.db, suite), c)
      for (const shown of MUST_SHOW.get(suite.scenarios.packId)?.get(c.label) ?? [])
        expect(text).toContain(shown)
      await expectPin(id, 'enforcement', text, c.label)
    })
  }
})
