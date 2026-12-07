import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createClock } from '@/features/clocks/createClock'
import { startNextPeriod } from '@/features/clocks/recurrence'
import { loadPack } from '@/features/packs/loadPack'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StartEvent } from '@/features/packs/schema'
import { clocksDailyJob } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_PERMIT_REVIEW } from '@/test/packs/xx/permitReview'
import {
  appOf,
  issuedPermit,
  NO_FACTS,
  REVIEW_RULE,
  reviewClocks,
  setupReviewWorld,
  staffClocks,
} from '@/test/permitReviewFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb

beforeAll(() => {
  setActivePackForTest(XX_PERMIT_REVIEW)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  await setupReviewWorld(handle)
})
afterEach(async () => {
  await handle.drop()
})

describe('the recurring review clock', () => {
  it('issuing the permit starts the first period', async () => {
    const id = await issuedPermit(d('2027-03-15'))
    expect(
      (await reviewClocks(id)).map((c) => [c.startEvent, c.startDate, c.currentDue, c.status]),
    ).toEqual([['permit_issued', '2027-03-15', '2028-03-15', 'running']])
  })

  it('startNextPeriod writes a review_recorded clock from the given date', async () => {
    const id = await issuedPermit(d('2027-03-15'))
    await handle.db.transaction((tx) =>
      startNextPeriod(tx, { applicationId: id, rule: REVIEW_RULE, from: d('2028-02-22') }, signal),
    )
    expect((await reviewClocks(id))[1]).toMatchObject({
      startEvent: 'review_recorded',
      startDate: '2028-02-22',
      currentDue: '2029-02-22',
      lengthUnit: 'months',
      lengthValue: 12,
    })
  })

  it('re-creating a restarted period from its stored event keeps the recurrence length, as a rule transition does', async () => {
    const id = await issuedPermit(d('2027-03-15'))
    const threeMonthFirst = { ...REVIEW_RULE, length: { unit: 'months' as const, value: 3 } }
    await handle.db.transaction((tx) =>
      createClock(
        tx,
        {
          owner: { kind: 'application', id },
          rule: threeMonthFirst,
          facts: NO_FACTS,
          event: 'review_recorded',
          onDate: d('2028-02-22'),
          pack: loadPack(),
        },
        signal,
      ),
    )
    expect((await reviewClocks(id)).at(-1)).toMatchObject({
      startEvent: 'review_recorded',
      currentDue: '2029-02-22',
      lengthValue: 12,
    })
  })

  it('explains the restarted clock as Review recorded', async () => {
    const id = await issuedPermit(d('2027-03-15'))
    await handle.db.transaction((tx) =>
      startNextPeriod(tx, { applicationId: id, rule: REVIEW_RULE, from: d('2028-02-22') }, signal),
    )
    expect((await staffClocks(id)).map((c) => c.startEvent)).toEqual([
      'Permit issued',
      'Review recorded',
    ])
  })

  it('an overdue period flips to overdue and the permit stays issued', async () => {
    const id = await issuedPermit(d('2027-03-15'))
    await runJob(handle.db, clocksDailyJob, { today: d('2028-03-20') }, signal)
    expect((await reviewClocks(id))[0]?.status).toBe('overdue')
    expect((await appOf(id))?.state).toBe('issued')
  })
})
