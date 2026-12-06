import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import type { BoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_PERMIT_REVIEW } from '@/test/packs/xx/permitReview'
import { postAction } from '@/test/panelForm'
import { REVIEW_NOW } from '@/test/permitReviewFixtures'
import { appOfReview, authorizedReview, setupHearingWorld } from '@/test/reviewHearingFixtures'
import { recordRevocationDecisionAction } from './permitReviewActions'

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

it('revokes a pinned permit on review through the revocation form', async () => {
  const review = await authorizedReview()
  const applicationId = await appOfReview(review)
  const posted = await postAction(
    handle.db,
    world.staff,
    recordRevocationDecisionAction,
    { reviewId: review, actedOn: '2028-05-15', revoke: 'revoke' },
    REVIEW_NOW,
  )
  expect(posted).toMatchObject({ ok: true })
  const [row] = await handle.db
    .select()
    .from(applications)
    .where(eq(applications.id, applicationId))
  expect(row).toMatchObject({
    lifecycleKey: 'xx.board_hearing',
    state: 'closed',
    closureReason: 'revoked_on_review',
  })
  const moves = await caseTransitionsFor(handle.db, { kind: 'application', id: applicationId })
  expect(moves.map((m) => [m.transitionKey, m.effectiveOn])).toEqual([['revoke', '2028-05-15']])
})
