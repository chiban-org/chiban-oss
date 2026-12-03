import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { markComplete } from '@/features/building/completeness'
import { recordDecision } from '@/features/decisions/recordDecision'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { FIXTURE_VOTES } from '@/test/hearingFixtures'
import { boardMeetingOn, KY_BOA_SUITE } from '@/test/kyBoardOfAdjustmentFixtures'
import { clocksOf } from '@/test/maineSubdivisionFixtures'
import { atSuiteTime, useSuiteClock } from '@/test/packSuite/clock'
import { type SuiteWorld, submitScenario, suiteWorld } from '@/test/packSuite/world'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const FILED = d('2027-03-01')
const VOTED = d('2027-04-14')
let handle: TestDb
let world: SuiteWorld

useSuiteClock()
beforeEach(async () => {
  handle = await makeTestDb()
  world = await suiteWorld(handle.db, KY_BOA_SUITE)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function filed(typeKey: string) {
  return await submitScenario(handle.db, world, {
    typeKey,
    receivedOn: FILED,
    values: { classification: 'nonresidential' },
  })
}

async function decided(applicationId: string) {
  const completed = await markComplete(
    handle.db,
    world.staff,
    { applicationId, completedDate: d('2027-03-02') },
    signal,
    atSuiteTime(d('2027-03-02')),
  )
  expect(completed.ok).toBe(true)
  const decision = await recordDecision(
    handle.db,
    world.staff,
    {
      applicationId,
      hearingId: null,
      meetingId: await boardMeetingOn(handle.db, VOTED, 'planning_commission'),
      votedOn: VOTED,
      outcome: 'approved',
      motion: 'Move to approve the preliminary plat.',
      votes: FIXTURE_VOTES,
      findings: 'The plat meets the subdivision regulations.',
    },
    signal,
    atSuiteTime(VOTED),
  )
  expect(decision.ok).toBe(true)
}

describe('Kentucky plat decision clocks', () => {
  it('a preliminary plat filed 2027-03-01 is due Tuesday 2027-06-01, past Memorial Day', async () => {
    const id = await filed('PP')
    expect(
      (await clocksOf(handle.db, id, 'ky.plat.preliminary_decision')).map((c) => [
        c.status,
        c.currentDue,
      ]),
    ).toEqual([['running', '2027-06-01']])
  })

  it('deciding the preliminary plat meets its clock while a final plat keeps its own', async () => {
    const preliminary = await filed('PP')
    const final = await filed('FP')
    await decided(preliminary)
    expect(
      (await clocksOf(handle.db, preliminary, 'ky.plat.preliminary_decision')).map((c) => c.status),
    ).toEqual(['met'])
    expect(
      (await clocksOf(handle.db, final, 'ky.plat.final_decision')).map((c) => [
        c.status,
        c.currentDue,
      ]),
    ).toEqual([['running', '2027-06-01']])
    expect(await clocksOf(handle.db, final, 'ky.plat.preliminary_decision')).toEqual([])
  })
})
