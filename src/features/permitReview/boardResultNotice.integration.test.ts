import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { recordReviewBoardResult } from '@/features/permitReview/boardResult'
import { recordReviewHearingNotice } from '@/features/permitReview/hearing'
import type { BoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_PERMIT_REVIEW_WITHOUT_NOTICE } from '@/test/packs/xx/permitReview'
import { evidence, REVIEW_NOW } from '@/test/permitReviewFixtures'
import {
  expectedHearing,
  hearingRow,
  MEETINGS,
  result,
  scheduledReview,
  setupHearingWorld,
} from '@/test/reviewHearingFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let world: BoardWorld

beforeAll(() => {
  setActivePackForTest(XX_PERMIT_REVIEW_WITHOUT_NOTICE)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupHearingWorld(handle, XX_PERMIT_REVIEW_WITHOUT_NOTICE)
})
afterEach(async () => {
  await handle.drop()
})

describe('a review hearing without a landowner notice deadline', () => {
  it('takes the notice but refuses the board result', async () => {
    const review = await scheduledReview(MEETINGS.m0511)
    expect((await hearingRow(review))?.noticeClockId).toBeNull()
    const noticed = await recordReviewHearingNotice(
      handle.db,
      world.staff,
      {
        reviewId: review,
        sentOn: '2028-05-01' as CivilDate,
        documentId: evidence(),
        ...(await expectedHearing(review)),
      },
      signal,
      REVIEW_NOW,
    )
    expect(noticed.ok).toBe(true)
    expect(
      await recordReviewBoardResult(handle.db, world.staff, result(review), signal, REVIEW_NOW),
    ).toEqual({ ok: false, error: 'notice_deadline_missing' })
  })
})
