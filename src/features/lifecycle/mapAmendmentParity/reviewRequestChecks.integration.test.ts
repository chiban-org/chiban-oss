import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordEvents } from '@/db/schema'
import { scheduleLegislativeHearing } from '@/features/hearings/legislativeHearings'
import { setActivePackForTest } from '@/features/packs/registry'
import { closeAppealPeriods } from '@/jobs/appealsDaily'
import { makeTestDb, type TestDb } from '@/test/db'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { adopt, requestReview, transmitOn } from '@/test/mapAmendmentMoves'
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

const errorOf = (result: { ok: true } | { ok: false; error: unknown }) =>
  result.ok ? null : result.error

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

const requestOn = (id: string, filedOn: string, enteredOn = filedOn) =>
  requestReview(handle.db, world, id, filedOn, at(enteredOn))
const adoptOn = (id: string, votedOn: string) =>
  adopt(handle.db, world, id, { votedOn, now: at(votedOn) })

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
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
    expect(errorOf(await adoptOn(app, '2027-03-15'))).toBe('date_out_of_range')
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
    expect((await transmitOn(handle.db, world, app, '2027-04-11', 'transmit_late')).ok).toBe(true)
    const late = await requestReview(
      handle.db,
      world,
      app,
      '2027-03-30',
      at('2027-04-12'),
      'request_review_late',
    )
    expect(late.ok).toBe(true)
    expect(await expiries()).toEqual([])
    expect((await adoptOn(app, '2027-04-15')).ok).toBe(true)
    await closeOn('2027-05-18')
    expect(await expiries()).toEqual(['2027-05-18'])
  })

  it('enters a request filed before the transmittal after the transmittal is recorded', async () => {
    const app = await regimeApplication(false)
    expect((await transmitOn(handle.db, world, app, '2027-03-15')).ok).toBe(true)
    expect(errorOf(await requestOn(app, '2027-03-12', '2027-03-16'))).toBeNull()
  })

  it('still refuses a request dated before the recommendation', async () => {
    const app = await regimeApplication(false)
    expect(errorOf(await requestOn(app, '2027-03-09', '2027-03-16'))).toBe('date_out_of_range')
  })

  it('refuses evidence that belongs to another application', async () => {
    const app = await regimeApplication(false)
    const other = await completedMapAmendment(handle.db, world)
    const foreign = await applicationDocument(handle.db, other, 'Request letter')
    const refused = await requestReview(
      handle.db,
      world,
      app,
      '2027-03-20',
      at('2027-03-20'),
      'request_review',
      {
        document_id: foreign,
      },
    )
    expect(errorOf(refused)).toBe('payload_invalid')
    const own = await applicationDocument(handle.db, app, 'Request letter')
    expect(
      (
        await requestReview(
          handle.db,
          world,
          app,
          '2027-03-20',
          at('2027-03-20'),
          'request_review',
          {
            document_id: own,
          },
        )
      ).ok,
    ).toBe(true)
  })
})
