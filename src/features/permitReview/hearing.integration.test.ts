import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { recordReviewBoardResult } from '@/features/permitReview/boardResult'
import { recordReviewHearingNotice, scheduleReviewHearing } from '@/features/permitReview/hearing'
import type { BoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_PERMIT_REVIEW } from '@/test/packs/xx/permitReview'
import { appOf, evidence, REVIEW_NOW } from '@/test/permitReviewFixtures'
import {
  appOfReview,
  compliantReview,
  expectedHearing,
  hearingRow,
  MEETINGS,
  nonCompliantReview,
  noticeClocks,
  noticedReview,
  result,
  scheduledReview,
  scheduledWithNotice,
  setupHearingWorld,
} from '@/test/reviewHearingFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const NOW = REVIEW_NOW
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

describe('the review hearing and the landowner notice', () => {
  it('scheduling the hearing starts the landowner notice clock 7 days before it', async () => {
    const review = await nonCompliantReview()
    expect(
      await scheduleReviewHearing(
        handle.db,
        world.staff,
        { reviewId: review, meetingId: MEETINGS.m0511 },
        signal,
        NOW,
      ),
    ).toEqual({ ok: true, value: { noticeDueOn: '2028-05-04' } })
  })

  it('rescheduling supersedes the notice clock, re-derives it and asks for the notice again', async () => {
    const review = await scheduledWithNotice(MEETINGS.m0511, d('2028-05-01'))
    await scheduleReviewHearing(
      handle.db,
      world.staff,
      { reviewId: review, meetingId: MEETINGS.m0525 },
      signal,
      NOW,
    )
    expect((await noticeClocks(review)).map((c) => [c.status, c.currentDue])).toEqual([
      ['superseded', '2028-05-04'],
      ['running', '2028-05-18'],
    ])
    expect(await hearingRow(review)).toMatchObject({ noticeSentOn: null, noticeDocumentId: null })
  })

  it('refuses a meeting of another board and a hearing on a compliant review', async () => {
    const wrongBoard = await scheduleReviewHearing(
      handle.db,
      world.staff,
      { reviewId: await nonCompliantReview(), meetingId: MEETINGS.planning },
      signal,
      NOW,
    )
    expect(wrongBoard).toEqual({ ok: false, error: 'wrong_board' })
    const compliant = await scheduleReviewHearing(
      handle.db,
      world.staff,
      { reviewId: await compliantReview(), meetingId: MEETINGS.m0511 },
      signal,
      NOW,
    )
    expect(compliant).toEqual({ ok: false, error: 'not_non_compliant' })
  })

  it('the board cannot record a result before timely notice is on file', async () => {
    const review = await scheduledReview(MEETINGS.m0511)
    expect(
      await recordReviewBoardResult(handle.db, world.staff, result(review), signal, NOW),
    ).toEqual({ ok: false, error: 'notice_missing' })
    const sent = await recordReviewHearingNotice(
      handle.db,
      world.staff,
      {
        reviewId: review,
        sentOn: d('2028-05-06'),
        documentId: evidence(),
        ...(await expectedHearing(review)),
      },
      signal,
      NOW,
    )
    expect(sent).toEqual({ ok: true, value: { late: true } })
    expect(
      await recordReviewBoardResult(handle.db, world.staff, result(review), signal, NOW),
    ).toEqual({ ok: false, error: 'notice_late' })
  })

  it('a notice dated on the cutoff is timely', async () => {
    const review = await scheduledWithNotice(MEETINGS.m0511, d('2028-05-04'))
    expect(
      (await recordReviewBoardResult(handle.db, world.staff, result(review), signal, NOW)).ok,
    ).toBe(true)
  })

  it('refuses a notice dated after the hearing and a notice document from another application', async () => {
    const review = await scheduledReview(MEETINGS.m0511)
    const late = await recordReviewHearingNotice(
      handle.db,
      world.staff,
      {
        reviewId: review,
        sentOn: d('2028-05-12'),
        documentId: evidence(),
        ...(await expectedHearing(review)),
      },
      signal,
      NOW,
    )
    expect(late).toEqual({ ok: false, error: 'after_hearing' })
    const other = await scheduledReview(MEETINGS.m0511)
    const wrong = await recordReviewHearingNotice(
      handle.db,
      world.staff,
      {
        reviewId: review,
        sentOn: d('2028-05-01'),
        documentId: evidence(await appOfReview(other)),
        ...(await expectedHearing(review)),
      },
      signal,
      NOW,
    )
    expect(wrong).toEqual({ ok: false, error: 'document_not_found' })
  })

  it('authorization needs both findings', async () => {
    const review = await noticedReview()
    expect(
      await recordReviewBoardResult(
        handle.db,
        world.staff,
        result(review, { reportTrue: true, noStepsTaken: false, authorizesRevocation: true }),
        signal,
        NOW,
      ),
    ).toEqual({ ok: false, error: 'authorization_needs_both_findings' })
  })

  it('refuses a result before the hearing, without findings, and a second result', async () => {
    const review = await noticedReview()
    expect(
      await recordReviewBoardResult(
        handle.db,
        world.staff,
        result(review, { decidedOn: '2028-05-10' }),
        signal,
        NOW,
      ),
    ).toEqual({ ok: false, error: 'before_hearing' })
    expect(
      await recordReviewBoardResult(
        handle.db,
        world.staff,
        result(review, { findings: ' ' }),
        signal,
        NOW,
      ),
    ).toEqual({ ok: false, error: 'findings_required' })
    expect(
      (await recordReviewBoardResult(handle.db, world.staff, result(review), signal, NOW)).ok,
    ).toBe(true)
    expect(
      await recordReviewBoardResult(handle.db, world.staff, result(review), signal, NOW),
    ).toEqual({ ok: false, error: 'already_decided' })
  })

  it('a result without authorization keeps the permit and starts the next period from the review date', async () => {
    const review = await noticedReview()
    expect(
      await recordReviewBoardResult(
        handle.db,
        world.staff,
        result(review, { reportTrue: true, noStepsTaken: false, authorizesRevocation: false }),
        signal,
        NOW,
      ),
    ).toEqual({ ok: true, value: { survived: true, nextDueOn: '2029-02-22' } })
    expect((await appOf(await appOfReview(review)))?.state).toBe('issued')
  })
})
