import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  type LifecycleWorld,
  move,
  moveBy,
  openSiteReview,
  setupLifecycleWorld,
  sweep,
} from '@/test/lifecycleFixtures'
import {
  CLERK_TAKES_UP,
  SILENCE_DATED_AT_START,
  UNMAPPED_STATE_NAME,
} from '@/test/packs/xx/runnerEdgeVariants'
import { ON_REQUEST } from '@/test/packs/xx/runnerVariants'
import { err } from '@/types/result'
import { availableMoves } from './availableMoves'

const APPLICANT = { kind: 'reserved', actor: 'applicant' } as const
const signal = new AbortController().signal
const vote = (outcome: string, on: string) => ({
  outcome,
  voted_on: on,
  motion: 'Move to reconsider',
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

describe('the admissible date range', () => {
  it('starts at the latest move, not the latest effective date', async () => {
    setActivePackForTest(SILENCE_DATED_AT_START)
    await move(handle.db, world, ref, 'take_up', {}, '2027-01-15')
    const asked = await moveBy(
      handle.db,
      world,
      { recordedBy: world.staff, decidedBy: APPLICANT },
      {
        ref,
        transitionKey: 'request_grant',
        payload: {
          requested_by: 'aggrieved_person',
          requester_name: 'Ada Moss',
          status: 'pending',
        },
        effectiveOn: '2027-02-10',
      },
    )
    expect(asked.ok).toBe(true)
    expect((await sweep(handle.db, '2027-02-16')).fired).toHaveLength(1)
    const listed = await availableMoves(
      handle.db,
      ref,
      world.staff,
      signal,
      new Date('2027-02-20T16:00:00Z'),
    )
    expect(listed.find((m) => m.transitionKey === 'reconsider')).toMatchObject({
      earliestOn: '2027-01-15',
    })
    const reconsidered = await move(
      handle.db,
      world,
      ref,
      'reconsider',
      vote('reopen', '2027-02-05'),
      '2027-02-05',
    )
    expect(reconsidered.ok).toBe(true)
  })
})

describe('a move declared for a lifecycle role', () => {
  it('is listed for staff and recorded with a person as decider', async () => {
    setActivePackForTest(CLERK_TAKES_UP)
    const listed = await availableMoves(handle.db, ref, world.staff, signal)
    expect(listed.map((m) => m.transitionKey)).toContain('take_up')
    const moved = await move(handle.db, world, ref, 'take_up', {}, '2027-01-15', {
      kind: 'person',
      userId: world.staff.userId,
    })
    expect(moved.ok).toBe(true)
  })
})

describe('a review request recorded by a party', () => {
  const asked = {
    requested_by: 'aggrieved_person',
    requester_name: 'Ada Moss',
  }
  const request = (status: string) =>
    moveBy(
      handle.db,
      world,
      { recordedBy: world.applicant, decidedBy: APPLICANT },
      {
        ref,
        transitionKey: 'request_grant',
        payload: { ...asked, status },
        effectiveOn: '2027-02-18',
      },
    )

  it('may be pending but never certified or refused', async () => {
    await move(handle.db, world, ref, 'take_up', {}, '2027-01-15')
    setActivePackForTest(ON_REQUEST)
    expect(await request('certified')).toEqual(err('forbidden'))
    expect(await request('refused')).toEqual(err('forbidden'))
    expect((await request('pending')).ok).toBe(true)
    expect((await sweep(handle.db, '2027-02-19')).fired).toEqual([])
  })
})
