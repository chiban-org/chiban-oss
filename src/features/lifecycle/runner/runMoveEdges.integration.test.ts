import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  type LifecycleWorld,
  moveBy,
  openSiteReview,
  setupLifecycleWorld,
} from '@/test/lifecycleFixtures'
import { UNMAPPED_STATE_NAME } from '@/test/packs/xx/runnerEdgeVariants'

const APPLICANT = { kind: 'reserved', actor: 'applicant' } as const

let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupLifecycleWorld(handle.db)
  ref = await openSiteReview(handle.db, world, '2027-01-04')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('move targets', () => {
  it('reaches a state whose key is unmapped', async () => {
    setActivePackForTest(UNMAPPED_STATE_NAME)
    const moved = await moveBy(
      handle.db,
      world,
      { recordedBy: world.applicant, decidedBy: APPLICANT },
      { ref, transitionKey: 'abandon', payload: {}, effectiveOn: '2027-01-15' },
    )
    expect(moved.ok).toBe(true)
    expect(await loadCaseRow(handle.db, ref)).toMatchObject({ state: 'unmapped' })
  })
})
