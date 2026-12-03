import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordEvents } from '@/db/schema'
import { scheduleLegislativeHearing } from '@/features/mapAmendments/legislativeHearing'
import { latestLegislativeOutcomes } from '@/features/mapAmendments/legislativeOutcomes'
import { recordLegislativeAction } from '@/features/mapAmendments/recordLegislativeAction'
import { recordReviewRequest } from '@/features/mapAmendments/reviewRequest'
import { setActivePackForTest } from '@/features/packs/registry'
import { closeAppealPeriods } from '@/jobs/appealsDaily'
import { makeTestDb, type TestDb } from '@/test/db'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import {
  applicationDocument,
  at,
  clockRows,
  completedMapAmendment,
  heldCommissionHearing,
  recommend,
  runDaily,
  transmit,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: MapAmendmentWorld

async function regimeApplication(postRequestDeadline: boolean): Promise<string> {
  await publishLocalOptions(handle.db, world.admin, {
    map_amendment_regime: 'krs_100_2111',
    map_amendment_post_request_deadline: postRequestDeadline,
  })
  const id = await completedMapAmendment(handle.db, world)
  const { hearingId } = await heldCommissionHearing(handle.db, world, id)
  await recommend(handle.db, world, id, hearingId)
  return id
}

async function requestOn(applicationId: string, filedOn: string, enteredOn = filedOn) {
  return await recordReviewRequest(
    handle.db,
    world.staff,
    {
      applicationId,
      filedOn: d(filedOn),
      requestedBy: 'aggrieved_person',
      requesterName: 'Rowan Hale',
    },
    signal,
    at(enteredOn),
  )
}

async function adoptOn(applicationId: string, votedOn: string) {
  return await recordLegislativeAction(
    handle.db,
    world.staff,
    {
      applicationId,
      votedOn: d(votedOn),
      result: 'adopted',
      path: 'adopted_recommendation',
      conditions: [],
      findings: '',
      planFinding: 'agrees_with_plan',
      votesYes: 5,
      votesNo: 2,
      bodySize: 7,
    },
    signal,
    at(votedOn),
  )
}

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(XX_MAP_AMENDMENT)
  world = await setupMapAmendmentWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the council after a KRS 100.2111 review request', () => {
  it('meets the optional ordinance deadline when the council adopts in time', async () => {
    const app = await regimeApplication(true)
    await transmit(handle.db, world, app, '2027-03-12')
    expect((await requestOn(app, '2027-03-20')).ok).toBe(true)
    expect((await adoptOn(app, '2027-04-15')).ok).toBe(true)
    expect(await clockRows(handle.db, app, 'xx.ma.post_request_deadline')).toMatchObject([
      { status: 'met', metOn: '2027-04-15' },
    ])
  })

  it('refuses a council vote dated before the review request was filed', async () => {
    const app = await regimeApplication(false)
    await transmit(handle.db, world, app, '2027-03-12')
    expect((await requestOn(app, '2027-03-20')).ok).toBe(true)
    const refused = await adoptOn(app, '2027-03-15')
    expect(refused.ok ? null : refused.error).toBe('before_request')
  })

  it('refuses to schedule a council hearing before anyone asks for review', async () => {
    const app = await regimeApplication(false)
    await transmit(handle.db, world, app, '2027-03-12')
    const refused = await scheduleLegislativeHearing(
      handle.db,
      world.staff,
      {
        applicationId: app,
        hearingOn: d('2027-04-20'),
        startsAtMinute: 1140,
        location: 'City Hall',
      },
      signal,
    )
    expect(refused.ok ? null : refused.error).toBe('no_request')
  })

  it('drops the expiry of the superseded court window and records the replacement one', async () => {
    const app = await regimeApplication(false)
    const expiries = async () =>
      (
        await handle.db
          .select({ occurredOn: recordEvents.occurredOn })
          .from(recordEvents)
          .where(
            and(
              eq(recordEvents.applicationId, app),
              eq(recordEvents.kind, 'appeal_period_expired'),
            ),
          )
      ).map((r) => r.occurredOn)
    const closeOn = (today: string) =>
      handle.db.transaction((tx) => closeAppealPeriods(tx, d(today), signal))
    await runDaily(handle.db, '2027-04-01')
    await closeOn('2027-04-10')
    expect(await expiries()).toEqual(['2027-04-10'])
    await transmit(handle.db, world, app, '2027-04-11')
    expect((await requestOn(app, '2027-03-30', '2027-04-12')).ok).toBe(true)
    expect(await expiries()).toEqual([])
    expect((await adoptOn(app, '2027-04-15')).ok).toBe(true)
    await closeOn('2027-05-18')
    expect(await expiries()).toEqual(['2027-05-18'])
  })

  it('attributes a recommendation final without a request to the commission', async () => {
    const app = await regimeApplication(false)
    await runDaily(handle.db, '2027-04-01')
    expect((await latestLegislativeOutcomes(handle.db, [app])).get(app)).toMatchObject({
      boardKind: 'land_board',
      votedOn: '2027-03-10',
      legislativeBasis: 'operation_of_law',
    })
  })

  it('refuses evidence that belongs to another application', async () => {
    const app = await regimeApplication(false)
    const other = await completedMapAmendment(handle.db, world)
    const foreign = await applicationDocument(handle.db, other, 'Request letter')
    const refused = await recordReviewRequest(
      handle.db,
      world.staff,
      {
        applicationId: app,
        filedOn: d('2027-03-20'),
        requestedBy: 'aggrieved_person',
        requesterName: 'Rowan Hale',
        documentId: foreign,
      },
      signal,
      at('2027-03-20'),
    )
    expect(refused.ok ? null : refused.error).toBe('document_not_found')
    const own = await applicationDocument(handle.db, app, 'Request letter')
    expect(
      (
        await recordReviewRequest(
          handle.db,
          world.staff,
          {
            applicationId: app,
            filedOn: d('2027-03-20'),
            requestedBy: 'aggrieved_person',
            requesterName: 'Rowan Hale',
            documentId: own,
          },
          signal,
          at('2027-03-20'),
        )
      ).ok,
    ).toBe(true)
  })
})
