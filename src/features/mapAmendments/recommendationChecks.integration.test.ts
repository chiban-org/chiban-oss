import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recommendationRowsOf } from '@/features/mapAmendments/recommendationRows'
import {
  type RecommendationInput,
  recordRecommendation,
} from '@/features/mapAmendments/recordRecommendation'
import { setActivePackForTest } from '@/features/packs/registry'
import { scheduleMeetings } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import {
  at,
  completedMapAmendment,
  heldCommissionHearing,
  landBoardMeeting,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: MapAmendmentWorld
let app: string
let hearingId: string

function approve(overrides: Partial<RecommendationInput> = {}): RecommendationInput {
  return {
    applicationId: app,
    result: 'approve',
    hearingId,
    votedOn: d('2027-03-10'),
    conditions: [],
    findings: 'The rezoning agrees with the plan.',
    planFinding: 'agrees_with_plan',
    evidenceSummary: 'Staff report and two speakers.',
    votes: { for: 4, against: 2, abstain: 0, members: [] },
    ...overrides,
  }
}

function tie(overrides: Partial<RecommendationInput> = {}): RecommendationInput {
  return approve({
    result: 'tie',
    planFinding: null,
    votes: { for: 3, against: 3, abstain: 0, members: [] },
    ...overrides,
  })
}

function record(input: RecommendationInput, now = at(input.votedOn)) {
  return recordRecommendation(handle.db, world.staff, input, signal, now)
}

const errorOf = (result: { ok: true } | { ok: false; error: unknown }) =>
  result.ok ? null : result.error

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
  app = await completedMapAmendment(handle.db, world)
  hearingId = (await heldCommissionHearing(handle.db, world, app)).hearingId
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the commission vote behind a recommendation', () => {
  it('refuses an approval the commission voted down', async () => {
    const refused = await record(
      approve({ votes: { for: 1, against: 4, abstain: 0, members: [] } }),
    )
    expect(errorOf(refused)).toBe('motion_failed')
    expect(await recommendationRowsOf(handle.db, app)).toEqual([])
  })

  it('refuses a disapproval that did not carry', async () => {
    const refused = await record(
      approve({
        result: 'disapprove',
        planFinding: null,
        votes: { for: 2, against: 3, abstain: 0, members: [] },
      }),
    )
    expect(errorOf(refused)).toBe('motion_failed')
  })

  it('refuses a vote date that is not the date of the hearing meeting', async () => {
    const refused = await record(approve({ votedOn: d('2027-03-15') }))
    expect(errorOf(refused)).toBe('vote_not_at_meeting')
  })

  it('refuses a vote date that is not the date of the chosen later meeting', async () => {
    await scheduleMeetings(handle.db, world.staff, 'planning', ['2027-03-12'])
    const later = await landBoardMeeting(handle.db, '2027-03-12')
    const refused = await record(approve({ votedOn: d('2027-03-13'), meetingId: later }))
    expect(errorOf(refused)).toBe('vote_not_at_meeting')
  })

  it('refuses a vote breaking a tie that is dated before the tie', async () => {
    await scheduleMeetings(handle.db, world.staff, 'planning', ['2027-03-12'])
    const later = await landBoardMeeting(handle.db, '2027-03-12')
    expect((await record(tie({ votedOn: d('2027-03-12'), meetingId: later }))).ok).toBe(true)
    const refused = await record(approve(), at('2027-03-12'))
    expect(errorOf(refused)).toBe('before_tie')
  })
})
