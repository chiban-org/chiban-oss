import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { recordCompliantReview, recordNonCompliantReview } from '@/features/permitReview/reviews'
import { recordConditionsSatisfied } from '@/features/permitReview/satisfied'
import { clocksDailyJob } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import type { BoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_PERMIT_REVIEW } from '@/test/packs/xx/permitReview'
import {
  appOf,
  evidence,
  issuedPermit,
  moveTo,
  nonCompliant,
  openClockId,
  permitDataOf,
  REVIEW_NOW,
  reviewClocks,
  reviewRow,
  reviewRows,
  setupReviewWorld,
} from '@/test/permitReviewFixtures'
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
  world = await setupReviewWorld(handle)
})
afterEach(async () => {
  await handle.drop()
})

describe('recording an annual permit review', () => {
  it('a compliant review meets the period and starts the next one from the review date', async () => {
    const id = await issuedPermit(d('2027-03-15'))
    const clock = await openClockId(id)
    expect(
      await recordCompliantReview(
        handle.db,
        world.staff,
        { applicationId: id, expectedClockId: clock, reviewedOn: d('2028-02-22') },
        signal,
        NOW,
      ),
    ).toEqual({ ok: true, value: { reviewId: expect.any(String), nextDueOn: '2029-02-22' } })
    expect((await reviewClocks(id)).map((c) => [c.status, c.metOn, c.startDate])).toEqual([
      ['met', '2028-02-22', '2027-03-15'],
      ['running', null, '2028-02-22'],
    ])
  })

  it('a late review on an overdue period still restarts from the review date', async () => {
    const id = await issuedPermit(d('2027-03-15'))
    const clock = await openClockId(id)
    await runJob(handle.db, clocksDailyJob, { today: d('2028-04-01') }, signal)
    expect(
      (
        await recordCompliantReview(
          handle.db,
          world.staff,
          { applicationId: id, expectedClockId: clock, reviewedOn: d('2028-04-03') },
          signal,
          NOW,
        )
      ).ok,
    ).toBe(true)
    expect((await reviewClocks(id))[1]?.currentDue).toBe('2029-04-03')
  })

  it('a non-compliant review records the report and the same-day copy, meets the period and starts no new one', async () => {
    const id = await issuedPermit(d('2027-03-15'))
    const clock = await openClockId(id)
    const result = await recordNonCompliantReview(
      handle.db,
      world.staff,
      nonCompliant(id, clock, {
        reviewedOn: '2028-02-22',
        reportedOn: '2028-02-24',
        landownerCopiedOn: '2028-02-24',
      }),
      signal,
      NOW,
    )
    expect(result.ok).toBe(true)
    expect((await reviewClocks(id)).map((c) => c.status)).toEqual(['met'])
    expect(await reviewRow(id)).toMatchObject({
      result: 'not_compliant',
      reportedOn: '2028-02-24',
      landownerCopiedOn: '2028-02-24',
    })
  })

  it('refuses a landowner copy on another day, a report before the review, and an empty statement', async () => {
    const id = await issuedPermit(d('2027-03-15'))
    const clock = await openClockId(id)
    const copyOtherDay = await recordNonCompliantReview(
      handle.db,
      world.staff,
      nonCompliant(id, clock, { reportedOn: '2028-02-24', landownerCopiedOn: '2028-02-25' }),
      signal,
      NOW,
    )
    expect(copyOtherDay).toEqual({ ok: false, error: 'copy_not_same_day' })
    const beforeReview = await recordNonCompliantReview(
      handle.db,
      world.staff,
      nonCompliant(id, clock, {
        reviewedOn: '2028-02-24',
        reportedOn: '2028-02-23',
        landownerCopiedOn: '2028-02-23',
      }),
      signal,
      NOW,
    )
    expect(beforeReview).toEqual({ ok: false, error: 'report_before_review' })
    const emptyStatement = await recordNonCompliantReview(
      handle.db,
      world.staff,
      { ...nonCompliant(id, clock), noncompliance: ' ' },
      signal,
      NOW,
    )
    expect(emptyStatement).toEqual({ ok: false, error: 'noncompliance_required' })
  })

  it('refuses a report document that is not on the application', async () => {
    const id = await issuedPermit(d('2027-03-15'))
    const clock = await openClockId(id)
    const other = await issuedPermit(d('2027-03-16'))
    const wrong = await recordNonCompliantReview(
      handle.db,
      world.staff,
      { ...nonCompliant(id, clock), reportDocumentId: evidence(other) },
      signal,
      NOW,
    )
    expect(wrong).toEqual({ ok: false, error: 'document_not_found' })
  })

  it('permanently satisfied needs the request and the facts, ends the recurrence and notes the permit', async () => {
    const id = await issuedPermit(d('2027-03-15'))
    const clock = await openClockId(id)
    const noFacts = await recordConditionsSatisfied(
      handle.db,
      world.staff,
      {
        applicationId: id,
        expectedClockId: clock,
        requestedOn: d('2027-09-01'),
        determinedOn: d('2027-09-10'),
        facts: ' ',
      },
      signal,
      NOW,
    )
    expect(noFacts).toEqual({ ok: false, error: 'facts_required' })
    const early = await recordConditionsSatisfied(
      handle.db,
      world.staff,
      {
        applicationId: id,
        expectedClockId: clock,
        requestedOn: d('2027-09-11'),
        determinedOn: d('2027-09-10'),
        facts: 'Paving complete.',
      },
      signal,
      NOW,
    )
    expect(early).toEqual({ ok: false, error: 'determined_before_request' })
    const recorded = await recordConditionsSatisfied(
      handle.db,
      world.staff,
      {
        applicationId: id,
        expectedClockId: clock,
        requestedOn: d('2027-09-01'),
        determinedOn: d('2027-09-10'),
        facts: 'Paving and screening complete and inspected.',
      },
      signal,
      NOW,
    )
    expect(recorded.ok).toBe(true)
    expect((await reviewClocks(id)).map((c) => c.status)).toEqual(['met'])
    expect((await permitDataOf(id)).conditions.at(-1)).toBe(
      "All conditions permanently satisfied, determined September 10, 2027 on the applicant's request: Paving and screening complete and inspected.",
    )
    const after = await recordCompliantReview(
      handle.db,
      world.staff,
      { applicationId: id, expectedClockId: clock, reviewedOn: d('2027-10-01') },
      signal,
      NOW,
    )
    expect(after).toEqual({ ok: false, error: 'no_open_review' })
  })

  it('refuses a review dated before the period started or in the future, and on a permit that is not issued', async () => {
    const id = await issuedPermit(d('2027-03-15'))
    const clock = await openClockId(id)
    const input = (reviewedOn: string) => ({
      applicationId: id,
      expectedClockId: clock,
      reviewedOn: d(reviewedOn),
    })
    expect(
      await recordCompliantReview(handle.db, world.staff, input('2027-03-14'), signal, NOW),
    ).toEqual({ ok: false, error: 'before_period' })
    expect(
      await recordCompliantReview(handle.db, world.staff, input('2099-01-01'), signal, NOW),
    ).toEqual({ ok: false, error: 'future_date' })
    await moveTo(id, 'suspended')
    expect(
      await recordCompliantReview(handle.db, world.staff, input('2028-02-22'), signal, NOW),
    ).toEqual({ ok: false, error: 'not_issued' })
    expect((await appOf(id))?.state).toBe('suspended')
  })

  it('a double submit of the same compliant review records one review and starts one new period', async () => {
    const id = await issuedPermit(d('2027-03-15'))
    const clock = await openClockId(id)
    const input = { applicationId: id, expectedClockId: clock, reviewedOn: d('2028-02-22') }
    const first = await recordCompliantReview(handle.db, world.staff, input, signal, NOW)
    const second = await recordCompliantReview(handle.db, world.staff, input, signal, NOW)
    expect(first.ok).toBe(true)
    expect(second).toEqual({ ok: false, error: 'period_changed' })
    expect(await reviewRows(id)).toHaveLength(1)
    expect((await reviewClocks(id)).map((c) => c.status)).toEqual(['met', 'running'])
  })
})
