import { and, eq, ne } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { clocks } from '@/db/schema'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { setActivePackForTest } from '@/features/packs/registry'
import { scheduleReviewHearing } from '@/features/permitReview/hearing'
import type { BoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { runWhileApplicationLocked } from '@/test/lockOrder'
import { XX_PERMIT_REVIEW, XX_REVIEW_NOTICE_KEY } from '@/test/packs/xx/permitReview'
import { REVIEW_NOW } from '@/test/permitReviewFixtures'
import {
  appOfReview,
  MEETINGS,
  scheduledReview,
  setupHearingWorld,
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

describe('rescheduling a review hearing takes the application lock first', () => {
  it('leaves the notice clock free for a holder of the application lock', async () => {
    const review = await scheduledReview(MEETINGS.m0511)
    const applicationId = await appOfReview(review)
    const outcome = await runWhileApplicationLocked(
      handle.db,
      applicationId,
      () =>
        scheduleReviewHearing(
          handle.db,
          world.staff,
          { reviewId: review, meetingId: MEETINGS.m0525 },
          signal,
          REVIEW_NOW,
        ),
      (tx) =>
        tx
          .select({ id: clocks.id })
          .from(clocks)
          .where(
            and(
              clocksOfApplication(applicationId),
              eq(clocks.ruleKey, XX_REVIEW_NOTICE_KEY),
              ne(clocks.status, 'superseded'),
            ),
          )
          .for('update', { skipLocked: true }),
    )
    expect(outcome).toMatchObject({ finishedWhileLocked: false, rowFreeToHolder: true })
    expect(outcome.result.ok).toBe(true)
  })
})
