import { KY_PLAT_RECORDED } from '@packs/ky/determinations'
import { KY_CERTIFICATE_KEY } from '@packs/ky/rules/followUps'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { markComplete } from '@/features/building/completeness'
import { recordDecision } from '@/features/decisions/recordDecision'
import { recordDetermination } from '@/features/determinations/record'
import { scheduleHearing } from '@/features/hearings/hearings'
import { setActivePackForTest } from '@/features/packs/registry'
import { getPortalApplicationView } from '@/features/portal/portalView'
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

async function answeredPlat(answer: 'recorded' | 'unrecorded'): Promise<string> {
  const id = await filed('PP')
  const recorded = await recordDetermination(
    handle.db,
    world.staff,
    { applicationId: id, key: KY_PLAT_RECORDED, answer, reason: '', supplierKey: null },
    signal,
    atSuiteTime(d('2027-03-02')),
  )
  expect(recorded.ok).toBe(true)
  await decided(id)
  return id
}

describe('Kentucky preliminary plat restriction certificate', () => {
  it('a preliminary plat recorded with the county clerk starts no certificate (KRS 100.3681(1))', async () => {
    const id = await answeredPlat('recorded')
    expect(await clocksOf(handle.db, id, KY_CERTIFICATE_KEY)).toEqual([])
  })

  it('an unrecorded preliminary plat starts the certificate from the vote date', async () => {
    const id = await answeredPlat('unrecorded')
    expect(
      (await clocksOf(handle.db, id, KY_CERTIFICATE_KEY)).map((c) => [c.status, c.currentDue]),
    ).toEqual([['running', '2027-05-14']])
  })
})

describe('Kentucky plat hearing the commission elects to hold', () => {
  it.each([
    'PP',
    'FP',
  ])('schedules on an accepted %s that mails no abutter notice', async (prefix) => {
    const id = await filed(prefix)
    const completed = await markComplete(
      handle.db,
      world.staff,
      { applicationId: id, completedDate: d('2027-03-02') },
      signal,
      atSuiteTime(d('2027-03-02')),
    )
    expect(completed.ok).toBe(true)
    const scheduled = await scheduleHearing(
      handle.db,
      world.staff,
      {
        applicationId: id,
        meetingId: await boardMeetingOn(handle.db, VOTED, 'planning_commission'),
        kind: 'public_hearing',
      },
      signal,
    )
    expect(scheduled).toMatchObject({ ok: true })
  })
})

async function portalDecisionDue(applicationId: string, on: CivilDate) {
  const at = atSuiteTime(on)
  const view = await getPortalApplicationView(handle.db, world.applicant, applicationId, signal, at)
  return view.ok ? view.value.decisionDue : view.error
}

describe('Kentucky plat decision date on the applicant portal', () => {
  it('shows the decision date while it runs and marks it late once it passes', async () => {
    const id = await filed('PP')
    expect(await portalDecisionDue(id, d('2027-05-01'))).toEqual({
      date: '2027-06-01',
      late: false,
    })
    expect(await portalDecisionDue(id, d('2027-06-02'))).toEqual({ date: '2027-06-01', late: true })
  })
})
