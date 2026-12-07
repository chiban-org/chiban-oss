import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { placeHold, releaseHold } from '@/features/lifecycle/holds/caseHolds'
import { setActivePackForTest } from '@/features/packs/registry'
import { recordReviewBoardResult } from '@/features/permitReview/boardResult'
import type { BoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_PERMIT_REVIEW } from '@/test/packs/xx/permitReview'
import { XX_PERMIT_SUSPENSION } from '@/test/packs/xx/permitSuspension'
import { REVIEW_NOW, reviewClocks } from '@/test/permitReviewFixtures'
import {
  appOfReview,
  noticedReview,
  result,
  setupHearingWorld,
  survivedReview,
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

const openPeriods = async (applicationId: string) =>
  (await reviewClocks(applicationId))
    .filter((c) => c.status === 'running' || c.status === 'overdue')
    .map((c) => [c.startDate, c.currentDue])

const holds = new Map<string, string>()

async function move(applicationId: string, to: 'suspended' | 'issued') {
  const ref = { kind: 'application', id: applicationId } as const
  const on = d('2028-05-12')
  const done = await handle.db.transaction(async (tx) => {
    if (to === 'suspended') {
      const placed = await placeHold(
        tx,
        {
          case: ref,
          holdKind: XX_PERMIT_SUSPENSION,
          source: ref,
          placedOn: on,
          byTransitionId: null,
        },
        signal,
      )
      if (placed.ok) holds.set(applicationId, placed.value.holdId)
      return placed.ok
    }
    const holdId = holds.get(applicationId) ?? ''
    const released = await releaseHold(
      tx,
      { holdId, releasedOn: d('2028-05-20'), byTransitionId: null },
      world.staff,
      signal,
    )
    return released.ok
  })
  if (!done) throw new AppError(ErrorIds.DB_INVARIANT, `could not move the permit to ${to}`)
}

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
