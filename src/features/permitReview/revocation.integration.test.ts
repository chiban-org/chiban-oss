import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { recordCompliantReview } from '@/features/permitReview/reviews'
import { recordRevocationDecision } from '@/features/permitReview/revocation'
import type { BoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_PERMIT_REVIEW } from '@/test/packs/xx/permitReview'
import { appOf, REVIEW_NOW, reviewClocks } from '@/test/permitReviewFixtures'
import {
  appealNodeCount,
  appOfReview,
  authorizedReview,
  boardDecisionCount,
  hearingRow,
  setupHearingWorld,
  survivedReview,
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

describe('the official acts on the board authorization', () => {
  it('authorization alone changes nothing', async () => {
    const review = await authorizedReview()
    const app = await appOfReview(review)
    expect((await appOf(app))?.state).toBe('issued')
    expect((await reviewClocks(app)).filter((c) => c.status === 'running')).toEqual([])
  })

  it('the official revokes on a separate date; the permit closes as revoked_on_review and recurrence stops', async () => {
    const review = await authorizedReview()
    const app = await appOfReview(review)
    const staleClock = (await reviewClocks(app))[0]?.id ?? ''
    expect(
      (
        await recordRevocationDecision(
          handle.db,
          world.staff,
          { reviewId: review, actedOn: d('2028-05-15'), revoke: true },
          signal,
          NOW,
        )
      ).ok,
    ).toBe(true)
    expect(await appOf(app)).toMatchObject({ state: 'closed', closureReason: 'revoked_on_review' })
    expect(await hearingRow(review)).toMatchObject({
      officialActedOn: '2028-05-15',
      officialAction: 'revoked',
    })
    expect(
      await recordCompliantReview(
        handle.db,
        world.staff,
        { applicationId: app, expectedClockId: staleClock, reviewedOn: d('2028-06-01') },
        signal,
        NOW,
      ),
    ).toEqual({ ok: false, error: 'not_issued' })
    expect((await reviewClocks(app)).map((c) => c.status)).toEqual(['met'])
  })

  it('an official who may manage applications but not close permits gets its own refusal', async () => {
    const review = await authorizedReview()
    expect(
      await recordRevocationDecision(
        handle.db,
        world.admin,
        { reviewId: review, actedOn: d('2028-05-15'), revoke: true },
        signal,
        NOW,
      ),
    ).toEqual({ ok: false, error: 'transition_forbidden' })
  })

  it('revocation without authorization is refused', async () => {
    const review = await survivedReview()
    expect(
      await recordRevocationDecision(
        handle.db,
        world.staff,
        { reviewId: review, actedOn: d('2028-05-15'), revoke: true },
        signal,
        NOW,
      ),
    ).toEqual({ ok: false, error: 'not_authorized' })
  })

  it('an authorized official who does not revoke keeps the permit and starts the next period', async () => {
    const review = await authorizedReview()
    expect(
      await recordRevocationDecision(
        handle.db,
        world.staff,
        { reviewId: review, actedOn: d('2028-05-15'), revoke: false },
        signal,
        NOW,
      ),
    ).toEqual({ ok: true, value: { nextDueOn: '2029-02-22' } })
    expect(await hearingRow(review)).toMatchObject({ officialAction: 'not_revoked' })
  })

  it('refuses a date before the board result, a second act, and a future date', async () => {
    const review = await authorizedReview()
    const act = (actedOn: string) =>
      recordRevocationDecision(
        handle.db,
        world.staff,
        { reviewId: review, actedOn: d(actedOn), revoke: false },
        signal,
        NOW,
      )
    expect(await act('2028-05-10')).toEqual({ ok: false, error: 'before_board' })
    expect(await act('2099-01-01')).toEqual({ ok: false, error: 'future_date' })
    expect((await act('2028-05-15')).ok).toBe(true)
    expect(await act('2028-05-16')).toEqual({ ok: false, error: 'already_acted' })
  })

  it('a revoked permit is not a decision: no appeal node and no board decision is written', async () => {
    const review = await authorizedReview()
    const app = await appOfReview(review)
    const before = { nodes: await appealNodeCount(app), decisions: await boardDecisionCount(app) }
    await recordRevocationDecision(
      handle.db,
      world.staff,
      { reviewId: review, actedOn: d('2028-05-15'), revoke: true },
      signal,
      NOW,
    )
    expect({
      nodes: await appealNodeCount(app),
      decisions: await boardDecisionCount(app),
    }).toEqual(before)
  })
})
