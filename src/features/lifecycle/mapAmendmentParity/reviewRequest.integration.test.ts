import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { blockedMoves } from '@/features/lifecycle/blockedMoves'
import { firedMoveOf } from '@/features/lifecycle/readers/outcomeMoves'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import {
  decisionRowOf,
  type MapAmendmentWorld,
  setupMapAmendmentWorld,
  stateOf,
} from '@/test/mapAmendmentFixtures'
import { adopt, requestReview } from '@/test/mapAmendmentMoves'
import { operativeNodes } from '@/test/mapAmendmentReads'
import {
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

const signal = new AbortController().signal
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

const errorOf = (result: { ok: true } | { ok: false; error: unknown }) =>
  result.ok ? null : result.error
const ref = (id = app) => ({ kind: 'application', id }) as const
const request = (
  on: string,
  now = at(on),
  key: 'request_review' | 'request_review_late' = 'request_review',
  id = app,
  extra: Record<string, unknown> = {},
) => requestReview(handle.db, world, id, on, now, key, extra)
const dates = async (id: string, ruleKey: string) =>
  (await clockRows(handle.db, id, ruleKey)).map((c) => ({
    startDate: c.startDate,
    currentDue: c.currentDue,
  }))
const finalActionReasons = async (now: string) =>
  (await blockedMoves(handle.db, ref(), world.staff, signal, at(now))).find(
    (m) => m.transitionKey === 'final_action',
  )?.reasons

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
  app = await regimeApplication(false)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the KRS 100.2111 regime on the runner', () => {
  it('runs the wait for a review request as a clock, then meets it once one is filed', async () => {
    expect(await clockRows(handle.db, app, 'xx.ma.review_window')).toMatchObject([
      { status: 'running', currentDue: '2027-05-25' },
    ])
    expect((await request('2027-05-20')).ok).toBe(true)
    expect(await clockRows(handle.db, app, 'xx.ma.review_window')).toMatchObject([
      { status: 'met', metOn: '2027-05-20' },
    ])
  })

  it('binds no commission clock under the regime', async () =>
    expect(await clockRows(handle.db, app, 'xx.ma.commission')).toEqual([]))

  it('makes the recommendation final on day 22 as the commission decision, dated the vote', async () => {
    await runDaily(handle.db, '2027-05-26')
    expect(await stateOf(handle.db, app)).toMatchObject({ state: 'final_by_law' })
    expect(await firedMoveOf(handle.db, ref())).toMatchObject({
      transitionKey: 'commission_final',
      dueOn: '2027-05-25',
      firedOn: '2027-05-26',
      effectiveOn: '2027-05-04',
    })
    expect(await operativeNodes(handle.db, app)).toEqual([
      { kind: 'planning_decision', occurredOn: '2027-05-04', outcome: 'approved' },
    ])
    expect(await dates(app, 'xx.appeal.map_court')).toEqual([
      { startDate: '2027-05-04', currentDue: '2027-06-03' },
    ])
  })

  it('sends the case to the legislative body on a timely request', async () => {
    expect((await request('2027-05-20')).ok).toBe(true)
    expect(await stateOf(handle.db, app)).toMatchObject({
      state: 'with_legislative_body',
      substep: 'with_legislative_body',
    })
    await runDaily(handle.db, '2027-05-26')
    expect(await firedMoveOf(handle.db, ref())).toBeNull()
    expect(await clockRows(handle.db, app, 'xx.ma.post_request_deadline')).toEqual([])
  })

  it('records no review request from a refused one on an open case', async () => {
    expect(
      errorOf(
        await request('2027-05-20', at('2027-05-20'), 'request_review', app, { status: 'refused' }),
      ),
    ).toBe('payload_invalid')
    expect(await stateOf(handle.db, app)).toMatchObject({ state: 'awaiting_legislative_body' })
    expect((await request('2027-05-21')).ok).toBe(true)
  })

  it('keeps a final decision when a refused late request is entered', async () => {
    await runDaily(handle.db, '2027-05-26')
    expect(
      errorOf(
        await request('2027-05-24', at('2027-06-03'), 'request_review_late', app, {
          status: 'refused',
        }),
      ),
    ).toBe('payload_invalid')
    expect(await stateOf(handle.db, app)).toMatchObject({ state: 'final_by_law' })
    expect(await operativeNodes(handle.db, app)).toHaveLength(1)
  })

  it('refuses a request filed on day 22', async () =>
    expect(errorOf(await request('2027-05-26'))).toBe('condition_unmet'))

  it('refuses a second request and one before the vote', async () => {
    expect(errorOf(await request('2027-05-03', at('2027-05-20')))).toBe('date_out_of_range')
    await request('2027-05-20')
    expect(errorOf(await request('2027-05-21'))).toBe('condition_unmet')
  })

  it('supersedes a fired commission-final outcome with a request filed day 20 and entered day 30', async () => {
    await runDaily(handle.db, '2027-05-26')
    expect((await request('2027-05-24', at('2027-06-03'), 'request_review_late')).ok).toBe(true)
    expect(await stateOf(handle.db, app)).toMatchObject({
      state: 'with_legislative_body',
      substep: 'with_legislative_body',
    })
    expect((await decisionRowOf(handle.db, app)).decidedOn).toBeNull()
    expect(await firedMoveOf(handle.db, ref())).toBeNull()
    expect(await operativeNodes(handle.db, app)).toEqual([])
  })

  it('refuses a legislative action under the regime without a request', async () => {
    await transmit(handle.db, world, app, '2027-05-06')
    expect(errorOf(await adopt(handle.db, world, app, { votedOn: '2027-05-20' }))).toBe(
      'condition_unmet',
    )
  })

  it('runs the optional deadline 90 days from the commission vote when the town turns it on', async () => {
    const withDeadline = await regimeApplication(true)
    await request('2027-05-20', at('2027-05-20'), 'request_review', withDeadline)
    expect(await dates(withDeadline, 'xx.ma.post_request_deadline')).toEqual([
      { startDate: '2027-05-04', currentDue: '2027-08-02' },
    ])
  })

  it('writes a legislative node when the body acts after a request', async () => {
    await transmit(handle.db, world, app, '2027-05-06')
    await request('2027-05-20')
    expect((await adopt(handle.db, world, app, { votedOn: '2027-07-01' })).ok).toBe(true)
    expect(await stateOf(handle.db, app)).toMatchObject({ state: 'adopted', substep: 'adopted' })
    expect(await nodesOf(handle.db, app)).toEqual([
      { kind: 'legislative_decision', occurredOn: '2027-07-01', outcome: 'approved' },
    ])
  })

  it('holds the council action back until the request is on file', async () => {
    await transmit(handle.db, world, app, '2027-05-06')
    expect((await finalActionReasons('2027-05-20'))?.length).toBeGreaterThan(0)
    await request('2027-05-20')
    expect(await finalActionReasons('2027-05-20')).toBeUndefined()
  })
})
