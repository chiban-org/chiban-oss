import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { recordReviewBoardResult } from '@/features/permitReview/boardResult'
import type { BoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { moveApplication } from '@/test/followUpFixtures'
import { XX_PERMIT_REVIEW } from '@/test/packs/xx/permitReview'
import { REVIEW_NOW, reviewClocks } from '@/test/permitReviewFixtures'
import {
  appOfReview,
  noticedReview,
  result,
  setupHearingWorld,
  survivedReview,
} from '@/test/reviewHearingFixtures'

const signal = new AbortController().signal
let handle: TestDb
let world: BoardWorld

beforeAll(() => {
  setActivePackForTest(XX_PERMIT_REVIEW)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupHearingWorld(handle)
})
afterEach(async () => {
  await handle.drop()
})

const openPeriods = async (applicationId: string) =>
  (await reviewClocks(applicationId))
    .filter((c) => c.status === 'running' || c.status === 'overdue')
    .map((c) => [c.startDate, c.currentDue])

const move = async (applicationId: string, to: 'suspended' | 'issued') =>
  await moveApplication(handle.db, world.admin, { applicationId, to, cutover: true })

describe('a permit that survives review while suspended', () => {
  it('gets its next period back from the review date when reinstated', async () => {
    const review = await noticedReview()
    const app = await appOfReview(review)
    await move(app, 'suspended')
    const recorded = await recordReviewBoardResult(
      handle.db,
      world.staff,
      result(review, { noStepsTaken: false, authorizesRevocation: false }),
      signal,
      REVIEW_NOW,
    )
    expect(recorded).toEqual({ ok: true, value: { survived: true, nextDueOn: null } })
    expect(await openPeriods(app)).toEqual([])
    await move(app, 'issued')
    expect(await openPeriods(app)).toEqual([['2028-02-22', '2029-02-22']])
  })

  it('a reinstatement after the period already restarted starts no second period', async () => {
    const app = await appOfReview(await survivedReview())
    await move(app, 'suspended')
    await move(app, 'issued')
    expect(await openPeriods(app)).toEqual([['2028-02-22', '2029-02-22']])
  })
})
