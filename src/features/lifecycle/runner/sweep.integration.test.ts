import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { caseTransitions } from '@/db/schema'
import { type CaseRef, caseLabel } from '@/features/lifecycle/caseRef'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  at16,
  clockRows,
  type LifecycleWorld,
  move,
  moveBy,
  openSiteReview,
  recordedAtOf,
  runClocksDaily,
  setupLifecycleWorld,
  sweep,
  transitionRows,
} from '@/test/lifecycleFixtures'
import {
  ON_FINALITY,
  ON_REQUEST,
  PRECONDITION_UNMET,
  SILENCE_OFF,
} from '@/test/packs/xx/runnerVariants'
import { ok } from '@/types/result'

const NONE = { fired: [], noOutcome: [], feesDeferred: [], failures: [] }
const asked = {
  requested_on: '2027-02-18',
  requested_by: 'aggrieved_person',
  requester_name: 'Ada Moss',
}

let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupLifecycleWorld(handle.db)
  ref = await openSiteReview(handle.db, world, '2027-01-04')
  await move(handle.db, world, ref, 'take_up', {}, '2027-01-15')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function sweepUnder(pack: StatePack, day: string) {
  setActivePackForTest(pack)
  return await sweep(handle.db, day)
}

async function requestUnder(
  pack: StatePack,
  payload: Record<string, unknown>,
  effectiveOn: string,
  recordedOn = effectiveOn,
) {
  setActivePackForTest(pack)
  return await moveBy(
    handle.db,
    world,
    {
      recordedBy: world.staff,
      decidedBy: { kind: 'reserved', actor: 'applicant' },
      now: at16(recordedOn),
    },
    { ref, transitionKey: 'request_grant', payload, effectiveOn },
  )
}

const vote = (outcome: string) => ({
  outcome,
  voted_on: '2027-02-10',
  motion: 'Move to decide',
  votes_for: 3,
  votes_against: 0,
  votes_abstain: 0,
  votes_recused: 0,
})

describe('sweeping lifecycle outcomes', () => {
  it('fires nothing before the deadline has passed', async () =>
    expect(await sweep(handle.db, '2027-02-15')).toEqual(NONE))

  it('grants by silence on elapse, dated the unrolled deadline', async () => {
    expect(await sweep(handle.db, '2027-02-16')).toEqual({ ...NONE, fired: [caseLabel(ref)] })
    expect(await transitionRows(handle.db, ref)).toContainEqual([
      'grant_by_silence',
      'before_land_board',
      'granted_by_silence',
      'grant',
      'staff_action',
      '2027-02-14',
    ])
    const [row] = await handle.db
      .select()
      .from(caseTransitions)
      .where(eq(caseTransitions.transitionKey, 'grant_by_silence'))
    expect(row).toMatchObject({
      recordedBy: null,
      decidedBy: { kind: 'reserved', actor: 'operation_of_law' },
      payload: {
        outcome: 'grant',
        clock: 'xx.sr.decision',
        trigger: 'on_elapse',
        due_on: '2027-02-15',
        fired_on: '2027-02-16',
      },
    })
  })

  it('fires once', async () => {
    await sweep(handle.db, '2027-02-16')
    expect(await sweep(handle.db, '2027-02-17')).toEqual(NONE)
  })

  it('reports no outcome when the town turned grants by silence off', async () => {
    expect(await sweepUnder(SILENCE_OFF, '2027-02-16')).toEqual({
      ...NONE,
      noOutcome: [caseLabel(ref)],
    })
    expect((await clockRows(handle.db, ref))[0]![5]).toBe('overdue')
  })

  it('reports no outcome when a precondition is unmet', async () =>
    expect(await sweepUnder(PRECONDITION_UNMET, '2027-02-16')).toEqual({
      ...NONE,
      noOutcome: [caseLabel(ref)],
    }))

  it('waits for a certified request, then dates the outcome on the request', async () => {
    expect(await sweepUnder(ON_REQUEST, '2027-02-16')).toEqual(NONE)
    await requestUnder(ON_REQUEST, { ...asked, status: 'pending' }, '2027-02-18')
    expect((await sweepUnder(ON_REQUEST, '2027-02-19')).fired).toEqual([])
    await requestUnder(ON_REQUEST, { ...asked, status: 'certified' }, '2027-02-18', '2027-02-22')
    expect((await sweepUnder(ON_REQUEST, '2027-02-23')).fired).toEqual([caseLabel(ref)])
    expect((await transitionRows(handle.db, ref)).at(-1)).toEqual([
      'grant_by_silence',
      'before_land_board',
      'granted_by_silence',
      'grant',
      'staff_action',
      '2027-02-18',
    ])
    expect(await recordedAtOf(handle.db, ref, 'grant_by_silence')).toEqual({
      effectiveOn: '2027-02-18',
      recordedAt: expect.any(String),
      firedOn: '2027-02-16',
    })
  })

  it('ignores a certified request dated on or before the deadline', async () => {
    await requestUnder(
      ON_REQUEST,
      { ...asked, requested_on: '2027-02-15', status: 'certified' },
      '2027-02-15',
    )
    expect(await sweepUnder(ON_REQUEST, '2027-02-16')).toEqual(NONE)
    expect(await loadCaseRow(handle.db, ref)).toMatchObject({ state: 'before_land_board' })
  })

  it('fires on finality like on elapse', async () =>
    expect((await sweepUnder(ON_FINALITY, '2027-02-16')).fired).toEqual([caseLabel(ref)]))

  it('leaves a decided case alone', async () => {
    await move(handle.db, world, ref, 'decide', vote('grant'), '2027-02-10')
    expect(await sweep(handle.db, '2027-02-16')).toEqual(NONE)
  })

  it('runs from the daily job and keeps its other work', async () => {
    expect(await runClocksDaily(handle.db, '2027-02-16')).toEqual(ok(undefined))
    expect(await loadCaseRow(handle.db, ref)).toMatchObject({ state: 'granted_by_silence' })
  })
})
