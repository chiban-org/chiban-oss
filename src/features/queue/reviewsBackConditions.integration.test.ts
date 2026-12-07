import { KY_MAP_AMENDMENT_PLAN } from '@packs/ky/scenarios/mapAmendmentCases'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { reviewAssignments } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { setActivePackForTest } from '@/features/packs/registry'
import { queueFacets } from '@/features/queue/queueFacets'
import { countWorkQueue, listWorkQueue, type WorkQueueFilters } from '@/features/queue/workQueue'
import { setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeUser } from '@/test/factories'
import { setupKyFollowUps } from '@/test/kyFollowUpFixtures'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { moveCase } from '@/test/mapAmendmentMoves'
import { atSuiteTime, useSuiteClock } from '@/test/packSuite/clock'
import { commissionMeeting, recommendedCase, transmitted } from '@/test/packSuite/mapAmendments'
import {
  XX_OPTIONAL_CLASSIFICATION_KEY,
  XX_OPTIONAL_STATES,
  XX_OPTIONAL_TYPE_KEY,
} from '@/test/packs/xx/optionalStateLifecycle'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const REVIEWS_BACK: WorkQueueFilters = { flags: ['reviewed'] }
const REQUESTED_ON = '2027-04-01' as CivilDate
const TODAY = '2027-04-02' as CivilDate

let handle: TestDb

useSuiteClock()
beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function signedOff(applicationId: string, assignedBy: string): Promise<void> {
  await handle.db.insert(reviewAssignments).values({
    applicationId,
    reviewerUserId: await makeUser(handle.db, { role: 'reviewer' }),
    assignedBy,
    status: 'signed_off',
  })
}

async function reviewsBack(actor: Actor) {
  const page = await listWorkQueue(
    handle.db,
    actor,
    { filters: REVIEWS_BACK, limit: 50 },
    signal,
    atSuiteTime(TODAY),
  )
  const [count] = await countWorkQueue(handle.db, actor, [REVIEWS_BACK], TODAY, signal)
  const facets = await queueFacets(
    handle.db,
    actor,
    { filters: {}, now: atSuiteTime(TODAY) },
    signal,
  )
  return {
    ids: page.rows.map((r) => r.applicationId).sort(),
    count,
    facet: facets.flags.get('reviewed') ?? 0,
  }
}

describe('reviews back, ready to decide, by the declared decision move', () => {
  it('counts a case whose decision goes straight to a final approval or denial', async () => {
    const world = await setupAppLifecycleWorld(handle.db, XX_OPTIONAL_STATES)
    await saveAndPublish(
      handle.db,
      world.admin,
      'application_type',
      XX_OPTIONAL_TYPE_KEY,
      appTypeBody({
        key: XX_OPTIONAL_TYPE_KEY,
        prefix: 'OPT',
        classification: XX_OPTIONAL_CLASSIFICATION_KEY,
        bindings: [],
        workflow: { allowsDirectIssue: false, substeps: [], closesOn: 'staff_closes' },
      }),
    )
    const made = async (state: string) =>
      (await makeApplication(handle.db, world, { state }, atSuiteTime(TODAY), XX_OPTIONAL_TYPE_KEY))
        .applicationId
    const ready = await made('under_review')
    const visiting = await made('site_visit')
    for (const id of [ready, visiting]) await signedOff(id, world.staff.userId)
    expect(await reviewsBack(world.staff)).toEqual({ ids: [ready], count: 1, facet: 1 })
  })

  it('leaves out a transmitted map amendment until review is asked for where the town requires it', async () => {
    const world = await setupKyFollowUps(handle.db)
    await publishLocalOptions(handle.db, world.admin, { map_amendment_regime: 'krs_100_2111' })
    const meetingId = await commissionMeeting(handle.db, world, KY_MAP_AMENDMENT_PLAN.hearingOn)
    const ma = await recommendedCase(handle.db, world, KY_MAP_AMENDMENT_PLAN, meetingId)
    await transmitted(handle.db, world, KY_MAP_AMENDMENT_PLAN, ma)
    await signedOff(ma, world.staff.userId)
    expect(await reviewsBack(world.staff)).toEqual({ ids: [], count: 0, facet: 0 })

    const requested = await moveCase(
      handle.db,
      world.staff,
      {
        applicationId: ma,
        transitionKey: 'request_review',
        effectiveOn: REQUESTED_ON,
        payload: {
          requested_by: 'aggrieved_person',
          requester_name: 'Rowan Hale',
          status: 'certified',
        },
      },
      atSuiteTime(REQUESTED_ON),
    )
    expect(requested.ok).toBe(true)
    expect(await reviewsBack(world.staff)).toEqual({ ids: [ma], count: 1, facet: 1 })
  })
})
