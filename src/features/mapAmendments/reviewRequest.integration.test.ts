import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { liveFiredOutcome } from '@/features/applications/firedOutcomes'
import { loadMapAmendmentPanel } from '@/features/mapAmendments/panelView'
import { recordLegislativeAction } from '@/features/mapAmendments/recordLegislativeAction'
import { recordReviewRequest } from '@/features/mapAmendments/reviewRequest'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import {
  type MapAmendmentWorld,
  setupMapAmendmentWorld,
  stateOf,
} from '@/test/mapAmendmentFixtures'
import {
  applicationRow,
  at,
  clockRows,
  completedMapAmendment,
  heldCommissionHearing,
  nodesOf,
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
let app: string

async function regimeApplication(postRequestDeadline: boolean): Promise<string> {
  await publishLocalOptions(handle.db, world.admin, {
    map_amendment_regime: 'krs_100_2111',
    map_amendment_post_request_deadline: postRequestDeadline,
  })
  const id = await completedMapAmendment(handle.db, world)
  const { hearingId } = await heldCommissionHearing(handle.db, world, id)
  await recommend(handle.db, world, id, hearingId, { votedOn: '2027-05-04' })
  return id
}

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(XX_MAP_AMENDMENT)
  world = await setupMapAmendmentWorld(handle.db)
  app = await regimeApplication(false)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function request(overrides: { filedOn?: CivilDate; applicationId?: string } = {}) {
  return {
    applicationId: app,
    filedOn: d('2027-05-20'),
    requestedBy: 'aggrieved_person' as const,
    requesterName: 'Rowan Hale',
    ...overrides,
  }
}

const errorOf = (result: { ok: true } | { ok: false; error: unknown }) =>
  result.ok ? null : result.error

const dates = async (id: string, ruleKey: string) =>
  (await clockRows(handle.db, id, ruleKey)).map((c) => ({
    startDate: c.startDate,
    currentDue: c.currentDue,
  }))

async function adoptOn(votedOn: string) {
  return await recordLegislativeAction(
    handle.db,
    world.staff,
    {
      applicationId: app,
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

describe('the KRS 100.2111 regime', () => {
  it('puts the wait for a review request on the work card, then drops it once one is filed', async () => {
    const waiting = await loadMapAmendmentPanel(
      handle.db,
      world.staff,
      app,
      signal,
      at('2027-05-10'),
    )
    expect(waiting?.legislativeWait?.awaitingReview).toContain('May 25, 2027')
    expect(
      (await recordReviewRequest(handle.db, world.staff, request(), signal, at('2027-05-20'))).ok,
    ).toBe(true)
    const asked = await loadMapAmendmentPanel(handle.db, world.staff, app, signal, at('2027-05-20'))
    expect(asked?.legislativeWait?.awaitingReview).toBeUndefined()
  })

  it('binds no commission clock under the regime', async () =>
    expect(await clockRows(handle.db, app, 'xx.ma.commission')).toEqual([]))

  it('makes the recommendation final on day 22 as the commission decision, dated the vote', async () => {
    await runDaily(handle.db, '2027-05-26')
    expect(await stateOf(handle.db, app)).toMatchObject({ state: 'decided' })
    expect(await liveFiredOutcome(handle.db, app)).toMatchObject({
      dueOn: '2027-05-25',
      legalEffectiveOn: '2027-05-04',
    })
    expect(await nodesOf(handle.db, app)).toEqual([
      { kind: 'planning_decision', occurredOn: '2027-05-04', outcome: 'approved' },
    ])
    expect(await dates(app, 'xx.appeal.map_court')).toEqual([
      { startDate: '2027-05-04', currentDue: '2027-06-03' },
    ])
  })

  it('sends the case to the legislative body on a timely request', async () => {
    const made = await recordReviewRequest(
      handle.db,
      world.staff,
      request(),
      signal,
      at('2027-05-20'),
    )
    expect(made.ok).toBe(true)
    expect(await clockRows(handle.db, app, 'xx.ma.review_window')).toMatchObject([
      { status: 'met', metOn: '2027-05-20' },
    ])
    expect(await stateOf(handle.db, app)).toMatchObject({
      state: 'under_review',
      substep: 'with_legislative_body',
    })
    await runDaily(handle.db, '2027-05-26')
    expect(await liveFiredOutcome(handle.db, app)).toBeNull()
    expect(await clockRows(handle.db, app, 'xx.ma.post_request_deadline')).toEqual([])
  })

  it('refuses a request filed on day 22', async () =>
    expect(
      errorOf(
        await recordReviewRequest(
          handle.db,
          world.staff,
          request({ filedOn: d('2027-05-26') }),
          signal,
          at('2027-05-26'),
        ),
      ),
    ).toBe('request_late'))

  it('refuses a second request and one before the vote', async () => {
    expect(
      errorOf(
        await recordReviewRequest(
          handle.db,
          world.staff,
          request({ filedOn: d('2027-05-03') }),
          signal,
          at('2027-05-20'),
        ),
      ),
    ).toBe('before_recommendation')
    await recordReviewRequest(handle.db, world.staff, request(), signal, at('2027-05-20'))
    expect(
      errorOf(
        await recordReviewRequest(handle.db, world.staff, request(), signal, at('2027-05-21')),
      ),
    ).toBe('already_requested')
  })

  it('supersedes a fired commission-final outcome with a request filed day 20 and entered day 30', async () => {
    await runDaily(handle.db, '2027-05-26')
    const made = await recordReviewRequest(
      handle.db,
      world.staff,
      request({ filedOn: d('2027-05-24') }),
      signal,
      at('2027-06-03'),
    )
    expect(made.ok).toBe(true)
    expect(await stateOf(handle.db, app)).toMatchObject({
      state: 'under_review',
      substep: 'with_legislative_body',
    })
    expect((await applicationRow(handle.db, app)).decidedOn).toBeNull()
    expect(await liveFiredOutcome(handle.db, app)).toBeNull()
    expect(await nodesOf(handle.db, app)).toEqual([])
  })

  it('refuses a legislative action under the regime without a request', async () => {
    await transmit(handle.db, world, app, '2027-05-06')
    expect(errorOf(await adoptOn('2027-05-20'))).toBe('no_request')
  })

  it('runs the optional deadline 90 days from the commission vote when the town turns it on', async () => {
    const withDeadline = await regimeApplication(true)
    await recordReviewRequest(
      handle.db,
      world.staff,
      request({ applicationId: withDeadline }),
      signal,
      at('2027-05-20'),
    )
    expect(await dates(withDeadline, 'xx.ma.post_request_deadline')).toEqual([
      { startDate: '2027-05-04', currentDue: '2027-08-02' },
    ])
  })

  it('writes a legislative node when the body acts after a request', async () => {
    await transmit(handle.db, world, app, '2027-05-06')
    await recordReviewRequest(handle.db, world.staff, request(), signal, at('2027-05-20'))
    expect((await adoptOn('2027-07-01')).ok).toBe(true)
    expect(await stateOf(handle.db, app)).toMatchObject({ state: 'decided', substep: 'adopted' })
    expect(await nodesOf(handle.db, app)).toEqual([
      { kind: 'legislative_decision', occurredOn: '2027-07-01', outcome: 'approved' },
    ])
  })

  it('offers the request on the panel and the council action only after it', async () => {
    await transmit(handle.db, world, app, '2027-05-06')
    const panel = () => loadMapAmendmentPanel(handle.db, world.staff, app, signal, at('2027-05-20'))
    expect(await panel()).toMatchObject({
      review: {
        text: 'The recommendation becomes final unless review by the legislative body is asked for by May 25, 2027.',
        offersRequest: true,
      },
      council: { offersAction: false, offersHearing: false },
    })
    await recordReviewRequest(handle.db, world.staff, request(), signal, at('2027-05-20'))
    expect(await panel()).toMatchObject({
      review: {
        text: 'Review by the legislative body was asked for by Rowan Hale on May 20, 2027.',
        offersRequest: false,
      },
      council: { offersAction: true, offersHearing: true },
    })
  })
})
