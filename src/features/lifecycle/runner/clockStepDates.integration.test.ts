import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  at16,
  type LifecycleWorld,
  moveBy,
  openSiteReview,
  setupLifecycleWorld,
} from '@/test/lifecycleFixtures'
import {
  DECISION_ONLY_FOR_OLD_FILINGS,
  LONGER_FOLLOW_UP_FOR_OLD_FILINGS,
} from '@/test/packs/xx/runnerEdgeVariants'

const vote = (on: string) => ({
  outcome: 'grant',
  voted_on: on,
  motion: 'Move to grant',
  votes_for: 3,
  votes_against: 0,
  votes_abstain: 0,
  votes_recused: 0,
})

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

async function recordLate(
  pack: StatePack,
  step: { key: string; payload: Record<string, unknown>; on: string; recordedOn: string },
) {
  setActivePackForTest(pack)
  const moved = await moveBy(
    handle.db,
    world,
    { recordedBy: world.staff, now: at16(step.recordedOn) },
    { ref, transitionKey: step.key, payload: step.payload, effectiveOn: step.on },
  )
  expect(moved.ok).toBe(true)
}

async function clockOf(ruleKey: string) {
  return (await clocksForCase(handle.db, ref)).find((c) => c.ruleKey === ruleKey)
}

describe('clock facts on a backdated move', () => {
  it('judges whether a clock starts on the move date, not the recording date', async () => {
    await recordLate(DECISION_ONLY_FOR_OLD_FILINGS, {
      key: 'take_up',
      payload: {},
      on: '2027-01-15',
      recordedOn: '2027-02-01',
    })
    expect(await clockOf('xx.sr.decision')).toBeUndefined()
  })

  it('sizes a follow-up clock on the move date, not the recording date', async () => {
    await recordLate(LONGER_FOLLOW_UP_FOR_OLD_FILINGS, {
      key: 'take_up',
      payload: {},
      on: '2027-01-15',
      recordedOn: '2027-01-15',
    })
    await recordLate(LONGER_FOLLOW_UP_FOR_OLD_FILINGS, {
      key: 'decide',
      payload: vote('2027-01-20'),
      on: '2027-01-20',
      recordedOn: '2027-02-10',
    })
    expect(await clockOf('xx.sr.record_grant')).toMatchObject({
      startDate: '2027-01-20',
      lengthValue: 90,
    })
  })
})
