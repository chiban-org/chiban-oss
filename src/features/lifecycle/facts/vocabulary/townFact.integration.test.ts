import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { blockedMoves } from '@/features/lifecycle/blockedMoves'
import { setActivePackForTest } from '@/features/packs/registry'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { type LifecycleWorld, openSiteReview, setupLifecycleWorld } from '@/test/lifecycleFixtures'
import { XX_CHARTER, XX_HOME_RULE_TAKE_UP } from '@/test/packs/xx/vocabulary/caseFactsTownFact'

const signal = new AbortController().signal
let handle: TestDb
let world: LifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupLifecycleWorld(handle.db, XX_HOME_RULE_TAKE_UP)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function publishCharter(value: string | null) {
  await saveAndPublish(handle.db, world.admin, 'local_options', 'default', {
    key: 'default',
    values: {},
    facts: { [XX_CHARTER]: value },
  })
}

async function takeUpBlockedBy(ref: Awaited<ReturnType<typeof openSiteReview>>) {
  const blocked = await blockedMoves(handle.db, ref, world.staff, signal)
  return blocked.find((b) => b.transitionKey === 'take_up')?.reasons ?? []
}

describe('a move that needs a categorical town fact', () => {
  it('is offered once the town publishes the value it names', async () => {
    const ref = await openSiteReview(handle.db, world, '2027-01-04')
    const unmet = ['Not yet: the town fact xx.charter is home_rule.']
    expect(await takeUpBlockedBy(ref)).toEqual(unmet)
    await publishCharter('general_law')
    expect(await takeUpBlockedBy(ref)).toEqual(unmet)
    await publishCharter('home_rule')
    expect(await takeUpBlockedBy(ref)).toEqual([])
  })
})
