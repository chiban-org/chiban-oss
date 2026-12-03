import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { adjustClock } from '@/features/clocks/adjustClock'
import { loadMapAmendmentPanel } from '@/features/mapAmendments/panelView'
import {
  latestRecommendation,
  recommendationRowsOf,
} from '@/features/mapAmendments/recommendationRows'
import {
  type RecommendationInput,
  recordForwardWithoutRecommendation,
  recordRecommendation,
} from '@/features/mapAmendments/recordRecommendation'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  type MapAmendmentWorld,
  setupMapAmendmentWorld,
  stateOf,
} from '@/test/mapAmendmentFixtures'
import {
  applicationDocument,
  at,
  clockIdOf,
  clockRows,
  clockStatus,
  completedMapAmendment,
  heldCommissionHearing,
  landBoardMeeting,
  landBoardMeetingOn,
  scheduledCommissionHearing,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const C1 = { code: 'C1', text: 'Buffer the north line.', precedent: false }
const SPLIT = { for: 4, against: 2, abstain: 0, members: [] }
const TIED = { for: 3, against: 3, abstain: 0, members: [] }
let handle: TestDb
let world: MapAmendmentWorld
let app: string
let hearingId: string
let meeting0324: string

function base(overrides: Partial<RecommendationInput>): RecommendationInput {
  return {
    applicationId: app,
    result: 'approve',
    hearingId,
    votedOn: d('2027-03-10'),
    conditions: [],
    findings: 'The rezoning agrees with the plan.',
    planFinding: 'agrees_with_plan',
    evidenceSummary: 'Staff report and two speakers.',
    votes: SPLIT,
    ...overrides,
  }
}

const approve = (o: Partial<RecommendationInput> = {}) => base(o)
const approveWithConditions = (o: Partial<RecommendationInput> = {}) =>
  base({ result: 'approve_with_conditions', conditions: [C1], ...o })
const disapprove = (o: Partial<RecommendationInput> = {}) =>
  base({ result: 'disapprove', planFinding: null, ...o })
const tie = (o: Partial<RecommendationInput> = {}) =>
  base({ result: 'tie', planFinding: null, votes: TIED, ...o })

function record(input: RecommendationInput, now = at(input.votedOn)) {
  return recordRecommendation(handle.db, world.staff, input, signal, now)
}

function forward(now: Date) {
  return recordForwardWithoutRecommendation(
    handle.db,
    world.staff,
    { applicationId: app },
    signal,
    now,
  )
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

describe('the commission recommendation', () => {
  it('records an approval with conditions without moving the application', async () => {
    expect((await record(approveWithConditions({ votedOn: d('2027-03-10') }))).ok).toBe(true)
    expect(await stateOf(handle.db, app)).toMatchObject({
      state: 'under_review',
      substep: 'recommended',
    })
    expect(await clockStatus(handle.db, app, 'xx.ma.commission')).toEqual({
      status: 'met',
      metOn: '2027-03-10',
    })
    expect(await clockRows(handle.db, app, 'xx.ma.legislative')).toMatchObject([
      { startDate: '2027-03-10', currentDue: '2027-06-08' },
    ])
  })

  it('refuses a recommendation before the hearing is held', async () => {
    const other = await completedMapAmendment(handle.db, world)
    const scheduled = await scheduledCommissionHearing(handle.db, world, other, '2027-03-24')
    const refused = await record(
      approve({ applicationId: other, hearingId: scheduled.hearingId }),
      at('2027-03-11'),
    )
    expect(refused.ok ? null : refused.error).toBe('hearing_not_held')
  })

  it('refuses conditions that do not match the result', async () => {
    const refused = await record(approve({ conditions: [C1] }))
    expect(refused.ok ? null : refused.error).toBe('conditions_mismatch')
  })

  it('refuses an approval without a plan finding', async () => {
    const refused = await record(approve({ planFinding: null }))
    expect(refused.ok ? null : refused.error).toBe('plan_finding_required')
  })

  it('refuses a vote after the unwaived commission clock ran out', async () => {
    const meetingId = await landBoardMeetingOn(handle.db, world, '2027-03-16')
    const refused = await record(approve({ votedOn: d('2027-03-16'), meetingId }), at('2027-03-16'))
    expect(refused.ok ? null : refused.error).toBe('after_commission_deadline')
  })

  it('rolls the recommendation back when the substep cannot move', async () => {
    const limited = { ...world.staff, roles: ['reviewer' as const] }
    const refused = await recordRecommendation(
      handle.db,
      limited,
      approve(),
      signal,
      at('2027-03-10'),
    )
    expect(refused.ok ? null : refused.error).toBe('forbidden')
    expect(await recommendationRowsOf(handle.db, app)).toEqual([])
    expect(await clockStatus(handle.db, app, 'xx.ma.commission')).toMatchObject({
      status: 'running',
    })
  })

  it('records a tie and starts the 30-day tie clock', async () => {
    await record(tie({ votedOn: d('2027-03-10') }))
    expect(await clockRows(handle.db, app, 'xx.ma.tie')).toMatchObject([
      { startDate: '2027-03-10', currentDue: '2027-04-09' },
    ])
    expect(await clockRows(handle.db, app, 'xx.ma.legislative')).toEqual([])
    expect(await stateOf(handle.db, app)).toMatchObject({ substep: 'tie' })
  })

  it('leaves the tie clock alone on a second tie', async () => {
    await record(tie({ votedOn: d('2027-03-10') }))
    expect((await record(tie({ votedOn: d('2027-03-24'), meetingId: meeting0324 }))).ok).toBe(true)
    expect(await clockRows(handle.db, app, 'xx.ma.tie')).toMatchObject([
      { startDate: '2027-03-10', currentDue: '2027-04-09', status: 'running' },
    ])
  })

  it('refuses a tie with untied votes', async () => {
    const refused = await record(tie({ votes: SPLIT }))
    expect(refused.ok ? null : refused.error).toBe('votes_not_tied')
  })

  it('breaks a tie at a later meeting', async () => {
    await record(tie({ votedOn: d('2027-03-10') }))
    expect((await record(approve({ votedOn: d('2027-03-24'), meetingId: meeting0324 }))).ok).toBe(
      true,
    )
    expect(await clockStatus(handle.db, app, 'xx.ma.tie')).toEqual({
      status: 'met',
      metOn: '2027-03-24',
    })
    expect(await clockRows(handle.db, app, 'xx.ma.legislative')).toMatchObject([
      { startDate: '2027-03-24' },
    ])
    expect(await stateOf(handle.db, app)).toMatchObject({ substep: 'recommended' })
  })

  it('refuses a second recommendation', async () => {
    await record(approve())
    const refused = await record(disapprove({ votedOn: d('2027-03-11') }), at('2027-03-11'))
    expect(refused.ok ? null : refused.error).toBe('already_recommended')
    expect(await recommendationRowsOf(handle.db, app)).toHaveLength(1)
  })

  it('forwards without recommendation only once the commission clock has run out', async () => {
    const early = await forward(at('2027-03-15'))
    expect(early.ok ? null : early.error).toBe('clock_not_lapsed')
    expect((await forward(at('2027-03-16'))).ok).toBe(true)
    expect(await latestRecommendation(handle.db, app)).toMatchObject({
      result: 'none',
      noneReason: 'lapsed',
      votedOn: '2027-03-15',
    })
    expect(await clockStatus(handle.db, app, 'xx.ma.commission')).toMatchObject({
      status: 'lapsed',
    })
    expect(await clockRows(handle.db, app, 'xx.ma.legislative')).toMatchObject([
      { startDate: '2027-03-15', currentDue: '2027-06-14' },
    ])
  })

  it('forwards after an unbroken tie with reason tie_unbroken', async () => {
    await record(tie({ votedOn: d('2027-03-10') }))
    expect((await forward(at('2027-04-10'))).ok).toBe(true)
    expect(await latestRecommendation(handle.db, app)).toMatchObject({
      result: 'none',
      noneReason: 'tie_unbroken',
      votedOn: '2027-04-09',
    })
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
      signal,
    )
    expect(waived.ok).toBe(true)
    const refused = await forward(at('2027-03-20'))
    expect(refused.ok ? null : refused.error).toBe('clock_waived')
  })

  it('offers the forms on the staff panel and then shows the result', async () => {
    const before = await loadMapAmendmentPanel(
      handle.db,
      world.staff,
      app,
      signal,
      at('2027-03-16'),
    )
    expect(before).toMatchObject({
      recommendationText: null,
      offersRecommendation: true,
      offersForward: true,
      canRecord: true,
    })
    expect(before?.hearings).toHaveLength(1)
    await record(approveWithConditions())
    const after = await loadMapAmendmentPanel(handle.db, world.staff, app, signal, at('2027-03-16'))
    expect(after).toMatchObject({
      recommendationText: 'The commission recommended approval with conditions on March 10, 2027.',
      offersRecommendation: false,
      offersForward: false,
    })
  })
})
