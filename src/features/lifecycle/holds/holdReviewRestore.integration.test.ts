import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { recordReviewBoardResult } from '@/features/permitReview/boardResult'
import type { BoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { moveApplication } from '@/test/followUpFixtures'
import { XX_REVIEW_RESTORE_KIND } from '@/test/packs/xx/holdKinds'
import { XX_HOLD_REVIEW_PACK } from '@/test/packs/xx/holdReviewRestore'
import { REVIEW_NOW, reviewClocks } from '@/test/permitReviewFixtures'
import { appOfReview, noticedReview, result, setupHearingWorld } from '@/test/reviewHearingFixtures'
import type { CivilDate } from '@/types/civilDate'
import { placeHold, releaseHold } from './caseHolds'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: BoardWorld

beforeAll(() => {
  setActivePackForTest(XX_HOLD_REVIEW_PACK)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupHearingWorld(handle, XX_HOLD_REVIEW_PACK)
})
afterEach(async () => {
  await handle.drop()
})

const openPeriods = async (applicationId: string) =>
  (await reviewClocks(applicationId))
    .filter((c) => c.status === 'running' || c.status === 'overdue')
    .map((c) => [c.startDate, c.currentDue])

async function survivedWhileSuspended(): Promise<string> {
  const review = await noticedReview()
  const app = await appOfReview(review)
  await moveApplication(handle.db, world.admin, {
    applicationId: app,
    to: 'suspended',
    cutover: true,
  })
  await recordReviewBoardResult(
    handle.db,
    world.staff,
    result(review, { noStepsTaken: false, authorizesRevocation: false }),
    signal,
    REVIEW_NOW,
  )
  return app
}

describe('a hold whose release restores the review period', () => {
  it('starts the next period from the review date when the hold is released', async () => {
    const app = await survivedWhileSuspended()
    const ref = { kind: 'application', id: app } as const
    const placed = await handle.db.transaction((tx) =>
      placeHold(
        tx,
        {
          case: ref,
          holdKind: XX_REVIEW_RESTORE_KIND.key,
          source: ref,
          placedOn: d('2028-05-12'),
          byTransitionId: null,
        },
        signal,
      ),
    )
    expect(await openPeriods(app)).toEqual([])
    await handle.db.transaction((tx) =>
      releaseHold(
        tx,
        {
          holdId: placed.ok ? placed.value.holdId : '',
          releasedOn: d('2028-05-20'),
          byTransitionId: null,
        },
        world.staff,
        signal,
      ),
    )
    expect(await openPeriods(app)).toEqual([['2028-02-22', '2029-02-22']])
  })
})
