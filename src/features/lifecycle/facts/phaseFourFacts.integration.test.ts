import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { issuedPermit, publishReviewlessPermit } from '@/test/laterCallerFixtures'
import { phaseFourFactsOf } from './phaseFourFacts'

const signal = new AbortController().signal

let handle: TestDb
let world: AppLifecycleWorld
let permit: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db)
  await publishReviewlessPermit(handle.db, world)
  permit = await issuedPermit(handle.db, world)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the phase 4 facts of a case', () => {
  it('reads the rules the classification binds and the category the case is in', async () => {
    const facts = await phaseFourFactsOf(handle.db, permit, signal)
    expect(facts.bound).toContain('xx.bp.decision')
    expect(facts.category).toBe('active')
  })
})
