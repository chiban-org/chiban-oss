import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { recordReviewBoardResult } from '@/features/permitReview/boardResult'
import { recordReviewHearingNotice, scheduleReviewHearing } from '@/features/permitReview/hearing'
import type { BoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_PERMIT_REVIEW } from '@/test/packs/xx/permitReview'
import { evidence, REVIEW_NOW } from '@/test/permitReviewFixtures'
import {
  expectedHearing,
  hearingRow,
  MEETINGS,
  noticeClocks,
  noticedReview,
  result,
  scheduledReview,
  setupHearingWorld,
} from '@/test/reviewHearingFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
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

const notice = async (reviewId: string, expected: Awaited<ReturnType<typeof expectedHearing>>) =>
  await recordReviewHearingNotice(
    handle.db,
    world.staff,
    { reviewId, sentOn: d('2028-05-01'), documentId: evidence(), ...expected },
    signal,
    REVIEW_NOW,
  )

describe('the landowner notice binds to the hearing it was opened for', () => {
  it('the hearing keeps the notice clock started for its meeting', async () => {
    const review = await scheduledReview(MEETINGS.m0511)
    const [clock] = await noticeClocks(review)
    expect((await hearingRow(review))?.noticeClockId).toBe(clock?.id)
  })

  it('refuses a notice opened for a meeting the hearing has since moved from', async () => {
    const review = await scheduledReview(MEETINGS.m0511)
    const stale = await expectedHearing(review)
    await scheduleReviewHearing(
      handle.db,
      world.staff,
      { reviewId: review, meetingId: MEETINGS.m0525 },
      signal,
      REVIEW_NOW,
    )
    expect(await notice(review, stale)).toEqual({ ok: false, error: 'hearing_changed' })
    expect(await hearingRow(review)).toMatchObject({ noticeSentOn: null })
    expect(
      await recordReviewBoardResult(
        handle.db,
        world.staff,
        result(review, { decidedOn: '2028-05-25' }),
        signal,
        REVIEW_NOW,
      ),
    ).toEqual({ ok: false, error: 'notice_missing' })
  })

  it('refuses a notice change once the board has recorded its findings', async () => {
    const review = await noticedReview()
    const expected = await expectedHearing(review)
    await recordReviewBoardResult(handle.db, world.staff, result(review), signal, REVIEW_NOW)
    expect(await notice(review, expected)).toEqual({ ok: false, error: 'already_decided' })
  })

  it('refuses moving the hearing to the meeting it is already on, keeping the notice', async () => {
    const review = await noticedReview()
    expect(
      await scheduleReviewHearing(
        handle.db,
        world.staff,
        { reviewId: review, meetingId: MEETINGS.m0511 },
        signal,
        REVIEW_NOW,
      ),
    ).toEqual({ ok: false, error: 'same_meeting' })
    expect(await hearingRow(review)).toMatchObject({ noticeSentOn: '2028-05-01' })
  })
})
