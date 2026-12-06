import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { adjustClock } from '@/features/clocks/adjustClock'
import { CASE_KIND_HOOKS } from '@/features/lifecycle/kinds/registry'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { scheduleMeetings } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  type MapAmendmentWorld,
  setupMapAmendmentWorld,
  stateOf,
} from '@/test/mapAmendmentFixtures'
import { forward, recommendMove, tieVote } from '@/test/mapAmendmentMoves'
import {
  applicationDocument,
  at,
  clockIdOf,
  clockRows,
  clockStatus,
  completedMapAmendment,
  heldCommissionHearing,
  landBoardMeeting,
  runDaily,
  scheduledCommissionHearing,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'

const C1 = { code: 'C1', text: 'Buffer the north line.', precedent: false }
let handle: TestDb
let world: MapAmendmentWorld
let app: string
let hearingId: string
let meeting0324: string

const ref = () => ({ kind: 'application', id: app }) as const
const errorOf = (result: { ok: true } | { ok: false; error: unknown }) =>
  result.ok ? null : result.error
const recommend = (overrides: Record<string, unknown> = {}, id = app, hearing = hearingId) =>
  recommendMove(handle.db, world, id, hearing, overrides)

function withFailingApplicationHook(): () => void {
  const original = CASE_KIND_HOOKS.application
  CASE_KIND_HOOKS.application = {
    afterMove: () => Promise.resolve({ ok: false, error: 'fees_incomplete' } as const),
  }
  return () => {
    CASE_KIND_HOOKS.application = original
  }
}

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
  app = await completedMapAmendment(handle.db, world)
  hearingId = (await heldCommissionHearing(handle.db, world, app)).hearingId
  meeting0324 = await landBoardMeeting(handle.db, '2027-03-24')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the commission recommendation on the runner', () => {
  it('records an approval with conditions and moves the case on', async () => {
    expect((await recommend({ conditions: [C1] })).ok).toBe(true)
    expect(await stateOf(handle.db, app)).toMatchObject({
      state: 'awaiting_legislative_body',
      substep: 'recommended',
    })
    expect(await clockStatus(handle.db, app, 'xx.ma.commission')).toEqual({
      status: 'met',
      metOn: '2027-03-10',
    })
    expect(await clockRows(handle.db, app, 'xx.ma.legislative')).toMatchObject([
      { startDate: '2027-03-10', currentDue: '2027-06-08' },
    ])
    expect((await caseEventsFor(handle.db, ref())).map((e) => e.key)).toEqual(
      expect.arrayContaining([
        'xx.recommendation_made',
        'xx.recommendation_voted',
        'xx.recommended_approval_with_conditions',
      ]),
    )
  })

  it('refuses a recommendation before the hearing is held', async () => {
    const other = await completedMapAmendment(handle.db, world)
    const scheduled = await scheduledCommissionHearing(handle.db, world, other, '2027-03-24')
    const refused = await recommend({ now: at('2027-03-11') }, other, scheduled.hearingId)
    expect(errorOf(refused)).toBe('payload_invalid')
  })

  it('refuses conditions that do not match the result', async () => {
    expect(errorOf(await recommend({ outcome: 'approved', conditions: [C1] }))).toBe(
      'payload_invalid',
    )
  })

  it('refuses an approval without a plan finding', async () => {
    expect(errorOf(await recommend({ plan_finding: undefined, outcome: 'approved' }))).toBe(
      'payload_invalid',
    )
  })

  it('refuses a vote after the unwaived commission clock ran out', async () => {
    expect(errorOf(await recommend({ votedOn: '2027-03-16', now: at('2027-03-16') }))).toBe(
      'condition_unmet',
    )
  })

  it('rolls the recommendation back when the hook fails', async () => {
    const restore = withFailingApplicationHook()
    try {
      expect(errorOf(await recommend())).toBe('effect_failed')
    } finally {
      restore()
    }
    expect((await caseTransitionsFor(handle.db, ref())).map((m) => m.transitionKey)).toEqual([
      'accept',
    ])
    expect(await stateOf(handle.db, app)).toMatchObject({
      state: 'commission_review',
      substep: 'hearing',
    })
    expect(await clockStatus(handle.db, app, 'xx.ma.commission')).toMatchObject({
      status: 'running',
    })
  })

  it('records a tie and starts the 30-day tie clock', async () => {
    await tieVote(handle.db, world, app, hearingId, '2027-03-10')
    expect(await stateOf(handle.db, app)).toMatchObject({ state: 'tied', substep: 'tie' })
    expect(await clockRows(handle.db, app, 'xx.ma.tie')).toMatchObject([
      { startDate: '2027-03-10', currentDue: '2027-04-09' },
    ])
    expect(await clockRows(handle.db, app, 'xx.ma.legislative')).toEqual([])
  })

  it('leaves the tie clock alone on a second tie', async () => {
    await tieVote(handle.db, world, app, hearingId, '2027-03-10')
    expect((await tieVote(handle.db, world, app, hearingId, '2027-03-24', meeting0324)).ok).toBe(
      true,
    )
    expect(await clockRows(handle.db, app, 'xx.ma.tie')).toMatchObject([
      { startDate: '2027-03-10', currentDue: '2027-04-09', status: 'running' },
    ])
  })

  it('refuses a tie with untied votes', async () => {
    const refused = await tieVote(handle.db, world, app, hearingId, '2027-03-10', undefined, {
      votes_for: 4,
      votes_against: 2,
    })
    expect(errorOf(refused)).toBe('payload_invalid')
  })

  it('breaks a tie at a later meeting', async () => {
    await tieVote(handle.db, world, app, hearingId, '2027-03-10')
    expect((await recommend({ votedOn: '2027-03-24' })).ok).toBe(true)
    expect(await clockStatus(handle.db, app, 'xx.ma.tie')).toEqual({
      status: 'met',
      metOn: '2027-03-24',
    })
    expect(await clockRows(handle.db, app, 'xx.ma.legislative')).toMatchObject([
      { startDate: '2027-03-24' },
    ])
    expect(await stateOf(handle.db, app)).toMatchObject({ substep: 'recommended' })
  })

  it('forwards after an unbroken tie on the tie due date', async () => {
    await tieVote(handle.db, world, app, hearingId, '2027-03-10')
    await runDaily(handle.db, '2027-04-10')
    expect((await forward(handle.db, world, app, '2027-04-09', at('2027-04-10'))).ok).toBe(true)
    expect(await clockStatus(handle.db, app, 'xx.ma.tie')).toMatchObject({ status: 'lapsed' })
    expect(await clockRows(handle.db, app, 'xx.ma.legislative')).toMatchObject([
      { startDate: '2027-04-09', currentDue: '2027-07-08' },
    ])
  })

  it('refuses a second recommendation', async () => {
    await recommend()
    expect(errorOf(await recommend({ outcome: 'denied', votedOn: '2027-03-11' }))).toBe(
      'invalid_transition',
    )
  })

  it('refuses a vote breaking a tie that is dated before the tie', async () => {
    await scheduleMeetings(handle.db, world.staff, 'planning', ['2027-03-12'])
    const later = await landBoardMeeting(handle.db, '2027-03-12')
    const tied = await tieVote(handle.db, world, app, hearingId, '2027-03-12', later)
    expect(tied.ok).toBe(true)
    expect(errorOf(await recommend())).toBe('date_out_of_range')
  })

  it('refuses an approval the commission voted down', async () => {
    expect(errorOf(await recommend({ votes_for: 1, votes_against: 4 }))).toBe('payload_invalid')
  })

  it('refuses a disapproval that did not carry', async () => {
    expect(errorOf(await recommend({ outcome: 'denied', votes_for: 2, votes_against: 3 }))).toBe(
      'payload_invalid',
    )
  })

  it('refuses a vote date that is not the date of the hearing meeting', async () => {
    expect(errorOf(await recommend({ votedOn: '2027-03-15', meeting_id: undefined }))).toBe(
      'payload_invalid',
    )
  })

  it('refuses a vote date that is not the date of the chosen later meeting', async () => {
    await scheduleMeetings(handle.db, world.staff, 'planning', ['2027-03-12'])
    const later = await landBoardMeeting(handle.db, '2027-03-12')
    expect(errorOf(await recommend({ votedOn: '2027-03-13', meeting_id: later }))).toBe(
      'payload_invalid',
    )
  })

  it('forwards only once the commission clock has run out', async () => {
    await runDaily(handle.db, '2027-03-15')
    expect(errorOf(await forward(handle.db, world, app, '2027-03-15', at('2027-03-15')))).toBe(
      'payload_invalid',
    )
    await runDaily(handle.db, '2027-03-16')
    expect((await forward(handle.db, world, app, '2027-03-15', at('2027-03-16'))).ok).toBe(true)
    expect(await clockStatus(handle.db, app, 'xx.ma.commission')).toMatchObject({
      status: 'lapsed',
    })
    expect(await clockRows(handle.db, app, 'xx.ma.legislative')).toMatchObject([
      { startDate: '2027-03-15', currentDue: '2027-06-14' },
    ])
  })

  it('refuses a forward when the commission clock was waived', async () => {
    const waived = await adjustClock(
      handle.db,
      world.staff,
      {
        clockId: await clockIdOf(handle.db, app, 'xx.ma.commission'),
        kind: 'waiver',
        reason: 'Applicant asked',
        applicantConsent: true,
        evidenceDocumentId: await applicationDocument(handle.db, app),
      },
      new AbortController().signal,
    )
    expect(waived.ok).toBe(true)
    await runDaily(handle.db, '2027-03-20')
    expect(errorOf(await forward(handle.db, world, app, '2027-03-15', at('2027-03-20')))).toBe(
      'payload_invalid',
    )
  })
})
