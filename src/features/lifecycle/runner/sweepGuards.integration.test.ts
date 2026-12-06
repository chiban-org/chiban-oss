import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type CaseRef, caseLabel } from '@/features/lifecycle/caseRef'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  clockRows,
  eventRows,
  type LifecycleWorld,
  move,
  openSiteReview,
  setupLifecycleWorld,
  sweep,
  transitionRows,
} from '@/test/lifecycleFixtures'
import { SILENCE_AFTER_ISSUE, SILENCE_WHILE_RUNNING } from '@/test/packs/xx/runnerEdgeVariants'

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

describe('a guarded move fired by law', () => {
  it('judges its guard on the clock before the sweep lapses it', async () => {
    setActivePackForTest(SILENCE_WHILE_RUNNING)
    expect((await sweep(handle.db, '2027-02-16')).fired).toEqual([caseLabel(ref)])
    expect(await loadCaseRow(handle.db, ref)).toMatchObject({ state: 'granted_by_silence' })
    expect((await clockRows(handle.db, ref))[0]![5]).toBe('lapsed')
  })

  it('leaves the clock, the case, its events and its moves alone when the guard fails', async () => {
    setActivePackForTest(SILENCE_AFTER_ISSUE)
    const before = {
      row: await loadCaseRow(handle.db, ref),
      events: await eventRows(handle.db, ref),
      moves: await transitionRows(handle.db, ref),
    }
    expect(await sweep(handle.db, '2027-02-16')).toEqual({
      fired: [],
      noOutcome: [],
      feesDeferred: [],
      failures: [`${caseLabel(ref)}: condition_unmet`],
    })
    expect((await clockRows(handle.db, ref))[0]![5]).toBe('overdue')
    expect(await loadCaseRow(handle.db, ref)).toEqual(before.row)
    expect(await eventRows(handle.db, ref)).toEqual(before.events)
    expect(await transitionRows(handle.db, ref)).toEqual(before.moves)
  })
})
