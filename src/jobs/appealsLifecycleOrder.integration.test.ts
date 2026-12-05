import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import { appealsDailyJob } from '@/jobs/appealsDaily'
import { runJob } from '@/jobs/defineJob'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  clockRows,
  type LifecycleWorld,
  move,
  openSiteReview,
  runClocksDaily,
  setupLifecycleWorld,
  transitionRows,
} from '@/test/lifecycleFixtures'
import { DECISION_AS_FILING_WINDOW } from '@/test/packs/xx/runnerEdgeVariants'
import type { CivilDate } from '@/types/civilDate'
import { ok } from '@/types/result'

const signal = new AbortController().signal

let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupLifecycleWorld(handle.db, DECISION_AS_FILING_WINDOW)
  ref = await openSiteReview(handle.db, world, '2027-01-04')
  await move(handle.db, world, ref, 'take_up', {}, '2027-01-15')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const appeals = async (day: string) =>
  expect(await runJob(handle.db, appealsDailyJob, { today: day as CivilDate }, signal)).toEqual(
    ok(undefined),
  )
const clocksDaily = async (day: string) =>
  expect(await runClocksDaily(handle.db, day)).toEqual(ok(undefined))

async function expectGrantedBySilence() {
  expect(await loadCaseRow(handle.db, ref)).toMatchObject({ state: 'granted_by_silence' })
  expect((await transitionRows(handle.db, ref)).at(-1)?.[0]).toBe('grant_by_silence')
  expect((await clockRows(handle.db, ref)).map((r) => [r[0], r[5]])).toEqual([
    ['xx.sr.decision', 'lapsed'],
    ['xx.sr.court_window', 'running'],
  ])
}

describe('a filing window that fires a lifecycle outcome', () => {
  it('still fires when the appeals job runs first', async () => {
    await appeals('2027-02-16')
    await clocksDaily('2027-02-16')
    await expectGrantedBySilence()
  })

  it('fires when the clocks job runs first', async () => {
    await clocksDaily('2027-02-16')
    await appeals('2027-02-16')
    await expectGrantedBySilence()
  })

  it('leaves the appeals job to lapse a window no lifecycle outcome names', async () => {
    await clocksDaily('2027-02-16')
    await appeals('2027-03-17')
    expect((await clockRows(handle.db, ref)).map((r) => [r[0], r[5]])).toEqual([
      ['xx.sr.decision', 'lapsed'],
      ['xx.sr.court_window', 'lapsed'],
    ])
  })
})
