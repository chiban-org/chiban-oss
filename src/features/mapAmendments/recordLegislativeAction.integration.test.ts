import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { legislativeActions } from '@/db/schema'
import {
  markLegislativeHearingHeld,
  scheduleLegislativeHearing,
} from '@/features/mapAmendments/legislativeHearing'
import type { LegislativeActionInput } from '@/features/mapAmendments/overrideCheck'
import { loadMapAmendmentPanel } from '@/features/mapAmendments/panelView'
import { recordLegislativeAction } from '@/features/mapAmendments/recordLegislativeAction'
import { recordForwardWithoutRecommendation } from '@/features/mapAmendments/recordRecommendation'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import {
  applicationRow,
  at,
  clockRows,
  clockStatus,
  completedMapAmendment,
  heldCommissionHearing,
  nodesOf,
  recommend,
  transmit,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const C1 = { code: 'C1', text: 'Buffer the north line.', precedent: false }
let handle: TestDb
let world: MapAmendmentWorld
let app: string

function action(overrides: Partial<LegislativeActionInput>): LegislativeActionInput {
  return {
    applicationId: app,
    votedOn: d('2027-05-20'),
    result: 'adopted_with_conditions',
    path: 'adopted_recommendation',
    conditions: [C1],
    findings: '',
    planFinding: 'agrees_with_plan',
    votesYes: 5,
    votesNo: 2,
    bodySize: 7,
    ...overrides,
  }
}

const adopt = (o: Partial<LegislativeActionInput> = {}) => action(o)
const denyOverride = (o: Partial<LegislativeActionInput> = {}) =>
  action({
    result: 'denied',
    path: 'commission_record',
    conditions: [],
    findings: 'Traffic.',
    planFinding: null,
    votesYes: 4,
    votesNo: 3,
    ...o,
  })

function act(input: LegislativeActionInput, now: Date) {
  return recordLegislativeAction(handle.db, world.staff, input, signal, now)
}

async function actionRow(applicationId: string) {
  const [row] = await handle.db
    .select()
    .from(legislativeActions)
    .where(eq(legislativeActions.applicationId, applicationId))
  return row
}

async function recommendedAndSent(id: string) {
  const { hearingId } = await heldCommissionHearing(handle.db, world, id)
  await recommend(handle.db, world, id, hearingId, {
    result: 'approve_with_conditions',
    conditions: [C1],
  })
  await transmit(handle.db, world, id)
}

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
  app = await completedMapAmendment(handle.db, world)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the legislative action', () => {
  it('adopts the recommendation, moves the case, writes the node and starts the court window', async () => {
    await recommendedAndSent(app)
    expect((await act(adopt({ votedOn: d('2027-05-20') }), at('2027-05-21'))).ok).toBe(true)
    expect(await applicationRow(handle.db, app)).toMatchObject({
      state: 'decided',
      substep: 'adopted',
      decidedOn: '2027-05-20',
    })
    expect(await clockStatus(handle.db, app, 'xx.ma.legislative')).toEqual({
      status: 'met',
      metOn: '2027-05-20',
    })
    expect(await nodesOf(handle.db, app)).toEqual([
      {
        kind: 'legislative_decision',
        occurredOn: '2027-05-20',
        outcome: 'approved_with_conditions',
      },
    ])
    expect(await clockRows(handle.db, app, 'xx.appeal.map_court')).toMatchObject([
      { startDate: '2027-05-20', currentDue: '2027-06-21' },
    ])
    expect(await actionRow(app)).toMatchObject({
      override: false,
      late: false,
      path: 'adopted_recommendation',
    })
    const panel = await loadMapAmendmentPanel(handle.db, world.staff, app, signal, at('2027-05-21'))
    expect(panel?.council).toMatchObject({
      actionText: 'The legislative body adopted the map amendment with conditions on May 20, 2027.',
      offersAction: false,
    })
  })

  it('refuses a vote dated after the 90th day', async () => {
    await recommendedAndSent(app)
    const refused = await act(denyOverride({ votedOn: d('2027-06-09') }), at('2027-06-09'))
    expect(refused.ok ? null : refused.error).toBe('after_deadline')
  })

  it('accepts a late vote on a case forwarded without a recommendation and marks it late', async () => {
    const forwarded = await recordForwardWithoutRecommendation(
      handle.db,
      world.staff,
      { applicationId: app },
      signal,
      at('2027-03-16'),
    )
    expect(forwarded.ok).toBe(true)
    await transmit(handle.db, world, app)
    const late = await act(
      adopt({
        votedOn: d('2027-06-20'),
        result: 'adopted',
        conditions: [],
        path: 'commission_record',
        findings: 'The plan calls for it.',
        votesYes: 3,
        votesNo: 2,
      }),
      at('2027-06-21'),
    )
    expect(late.ok).toBe(true)
    expect(await actionRow(app)).toMatchObject({ late: true, override: false, tieAdoption: false })
  })

  it('refuses a denial override without a majority of the entire body', async () => {
    await recommendedAndSent(app)
    const refused = await act(denyOverride({ votesYes: 3, votesNo: 2 }), at('2027-05-21'))
    expect(refused.ok ? null : refused.error).toBe('majority_of_entire_body_required')
  })

  it('refuses an action before any transmittal', async () => {
    const { hearingId } = await heldCommissionHearing(handle.db, world, app)
    await recommend(handle.db, world, app, hearingId)
    const refused = await act(adopt({ result: 'adopted', conditions: [] }), at('2027-05-21'))
    expect(refused.ok ? null : refused.error).toBe('not_transmitted')
  })

  it('records the own-hearing path with the held council hearing', async () => {
    await recommendedAndSent(app)
    const council = await scheduleLegislativeHearing(
      handle.db,
      world.staff,
      {
        applicationId: app,
        hearingOn: d('2027-05-06'),
        startsAtMinute: 1110,
        location: 'Council Chamber',
      },
      signal,
    )
    if (!council.ok) throw new Error(JSON.stringify(council.error))
    const held = await markLegislativeHearingHeld(
      handle.db,
      world.staff,
      { legislativeHearingId: council.value.legislativeHearingId, heldOn: d('2027-05-06') },
      signal,
      at('2027-05-07'),
    )
    expect(held.ok).toBe(true)
    const done = await act(
      adopt({
        path: 'own_hearing',
        legislativeHearingId: council.value.legislativeHearingId,
        findings: 'Heard again.',
      }),
      at('2027-05-21'),
    )
    expect(done.ok).toBe(true)
    expect(await actionRow(app)).toMatchObject({
      path: 'own_hearing',
      legislativeHearingId: council.value.legislativeHearingId,
    })
  })

  it('refuses the own-hearing path without a held council hearing', async () => {
    await recommendedAndSent(app)
    const refused = await act(adopt({ path: 'own_hearing', findings: 'Heard.' }), at('2027-05-21'))
    expect(refused.ok ? null : refused.error).toBe('own_hearing_missing')
  })
})
