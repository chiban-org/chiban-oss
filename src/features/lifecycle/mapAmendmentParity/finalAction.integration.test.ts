import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  markLegislativeHearingHeld,
  scheduleLegislativeHearing,
} from '@/features/hearings/legislativeHearings'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  type MapAmendmentWorld,
  setupMapAmendmentWorld,
  stateOf,
} from '@/test/mapAmendmentFixtures'
import { adopt, forward, tieVote, transmitOn } from '@/test/mapAmendmentMoves'
import { storedVote } from '@/test/mapAmendmentReads'
import {
  at,
  clockRows,
  clockStatus,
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
const C1 = { code: 'C1', text: 'Buffer the north line.', precedent: false }
let handle: TestDb
let world: MapAmendmentWorld
let app: string

const errorOf = (result: { ok: true } | { ok: false; error: unknown }) =>
  result.ok ? null : result.error
const act = (overrides: Parameters<typeof adopt>[3] = {}, id = app) =>
  adopt(handle.db, world, id, overrides)

async function recommendedAndSent(id: string, result: 'approve_with_conditions' | 'approve') {
  const { hearingId } = await heldCommissionHearing(handle.db, world, id)
  await recommend(handle.db, world, id, hearingId, {
    result,
    conditions: result === 'approve_with_conditions' ? [C1] : [],
  })
  await transmit(handle.db, world, id)
}

const denial = (votedOn = '2027-05-20', overrides: Record<string, unknown> = {}) => ({
  outcome: 'denied' as const,
  votedOn,
  basis: 'commission_record',
  findings: 'Traffic.',
  votes_for: 4,
  votes_against: 3,
  ...overrides,
})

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

describe('the legislative final action on the runner', () => {
  it('adopts the recommendation, moves the case, writes the node and starts the court window', async () => {
    await recommendedAndSent(app, 'approve_with_conditions')
    expect((await act({ votedOn: '2027-05-20', conditions: [C1] })).ok).toBe(true)
    expect(await stateOf(handle.db, app)).toMatchObject({
      state: 'adopted',
      stateCategory: 'decided',
      substep: 'adopted',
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
    expect(await storedVote(handle.db, app, 'final_action')).toMatchObject({
      vote_override: false,
      vote_tie_adoption: false,
      vote_late: false,
    })
  })

  it('refuses a vote dated after the 90th day', async () => {
    await recommendedAndSent(app, 'approve_with_conditions')
    expect(errorOf(await act({ ...denial('2027-06-09'), now: at('2027-06-09') }))).toBe(
      'condition_unmet',
    )
  })

  it('accepts a late vote on a forwarded case and stores it as late', async () => {
    expect((await forward(handle.db, world, app, '2027-03-15', at('2027-03-16'))).ok).toBe(true)
    expect((await transmitOn(handle.db, world, app, '2027-03-20')).ok).toBe(true)
    const late = await act({
      outcome: 'approved',
      votedOn: '2027-06-20',
      now: at('2027-06-20'),
      basis: 'commission_record',
      findings: 'F',
      plan_finding: 'agrees_with_plan',
      votes_for: 3,
      votes_against: 2,
    })
    expect(late.ok).toBe(true)
    expect(await storedVote(handle.db, app, 'final_action')).toMatchObject({
      vote_late: true,
      vote_override: false,
      vote_tie_adoption: false,
    })
  })

  it('stores an override and a tie adoption', async () => {
    await recommendedAndSent(app, 'approve')
    expect((await act(denial())).ok).toBe(true)
    expect(await storedVote(handle.db, app, 'final_action')).toMatchObject({ vote_override: true })

    const tied = await completedMapAmendment(handle.db, world)
    const { hearingId } = await heldCommissionHearing(handle.db, world, tied)
    expect((await tieVote(handle.db, world, tied, hearingId, '2027-03-10')).ok).toBe(true)
    expect((await forward(handle.db, world, tied, '2027-04-09', at('2027-04-10'))).ok).toBe(true)
    expect((await transmitOn(handle.db, world, tied, '2027-04-20')).ok).toBe(true)
    const adopted = await act(
      {
        outcome: 'approved',
        votedOn: '2027-05-20',
        basis: 'commission_record',
        findings: 'F',
        plan_finding: 'agrees_with_plan',
      },
      tied,
    )
    expect(adopted.ok).toBe(true)
    expect(await storedVote(handle.db, tied, 'final_action')).toMatchObject({
      vote_tie_adoption: true,
    })
  })

  it('refuses a denial override without a majority of the entire body', async () => {
    await recommendedAndSent(app, 'approve')
    expect(errorOf(await act(denial('2027-05-20', { votes_for: 3, votes_against: 2 })))).toBe(
      'payload_invalid',
    )
  })

  it('refuses an action before any transmittal', async () => {
    const { hearingId } = await heldCommissionHearing(handle.db, world, app)
    await recommend(handle.db, world, app, hearingId)
    expect(errorOf(await act({ votedOn: '2027-05-20' }))).toBe('invalid_transition')
  })

  it('refuses a vote dated before the transmittal', async () => {
    await recommendedAndSent(app, 'approve')
    expect(errorOf(await act({ votedOn: '2027-03-19' }))).toBe('date_out_of_range')
  })

  it('records the own-hearing path with the held council hearing', async () => {
    await recommendedAndSent(app, 'approve_with_conditions')
    const council = await scheduleLegislativeHearing(
      handle.db,
      world.staff,
      { applicationId: app, hearingOn: d('2027-05-06'), startsAtMinute: 1110, location: 'Chamber' },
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
    const done = await act({
      conditions: [C1],
      basis: 'own_hearing',
      legislative_hearing_id: council.value.legislativeHearingId,
      findings: 'Heard again.',
      plan_finding: 'agrees_with_plan',
    })
    expect(errorOf(done)).toBeNull()
    expect(await storedVote(handle.db, app, 'final_action')).toMatchObject({
      basis: 'own_hearing',
      legislative_hearing_id: council.value.legislativeHearingId,
    })
  })

  it('refuses the own-hearing path without a held council hearing', async () => {
    await recommendedAndSent(app, 'approve_with_conditions')
    expect(errorOf(await act({ conditions: [C1], basis: 'own_hearing', findings: 'Heard.' }))).toBe(
      'payload_invalid',
    )
  })

  it('leaves a fired case final when no vote follows', async () => {
    await recommendedAndSent(app, 'approve')
    await runDaily(handle.db, '2027-06-09')
    expect(await stateOf(handle.db, app)).toMatchObject({ state: 'final_by_law' })
  })
})
