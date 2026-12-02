import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeTestDb, type TestDb } from '@/test/db'
import { useSuiteClock } from '@/test/packSuite/clock'
import { RECORDS_MUST_SHOW } from '@/test/packSuite/packExpectations'
import { requiredPackEntry } from '@/test/packSuite/perPack'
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

describe.each(suiteCases())('records requests under %s', (id, suite) => {
  it('pins numbers, response dates, statements and exemptions', async () => {
    await selectSuitePack(suite)
    const { recordsPin } = await import('@/test/packSuite/records')
    const { suiteGateLines, suiteWorld } = await import('@/test/packSuite/world')
    const world = await suiteWorld(handle.db, suite)
    const text = await recordsPin(handle.db, world)
    const gates = suiteGateLines(world)
    expect(gates.registered).toEqual(gates.expected)
    for (const shown of requiredPackEntry(RECORDS_MUST_SHOW, suite.scenarios.packId)) {
      expect(text.replace(/\s+/g, ' ')).toContain(shown)
    }
    await expectPin(id, 'records', text)
    expectPinSet(id, 'records', [undefined])
  })
})
