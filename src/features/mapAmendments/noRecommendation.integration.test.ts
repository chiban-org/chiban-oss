import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import {
  type RecommendationInput,
  recordForwardWithoutRecommendation,
  recordRecommendation,
} from '@/features/mapAmendments/recordRecommendation'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { at, completedMapAmendment, heldCommissionHearing } from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let world: MapAmendmentWorld
let app: string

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

async function forward(now: string) {
  const sent = await recordForwardWithoutRecommendation(
    handle.db,
    world.staff,
    { applicationId: app },
    signal,
    at(now),
  )
  expect(sent.ok).toBe(true)
}

async function legislativeConsequence(now: string): Promise<string | undefined> {
  const view = await getStaffApplicationView(handle.db, world.staff, app, at(now), signal)
  return view?.clocks.find((c) => c.ruleKey === 'xx.ma.legislative')?.consequence
}

describe('the council deadline when the commission made no recommendation', () => {
  it('says nothing becomes final after an unbroken tie and the council must still act', async () => {
    const { hearingId } = await heldCommissionHearing(handle.db, world, app)
    const tie: RecommendationInput = {
      applicationId: app,
      result: 'tie',
      hearingId,
      votedOn: '2027-03-10' as CivilDate,
      conditions: [],
      findings: 'Findings.',
      planFinding: null,
      evidenceSummary: 'Evidence.',
      votes: { for: 3, against: 3, abstain: 0, members: [] },
    }
    expect(
      (await recordRecommendation(handle.db, world.staff, tie, signal, at('2027-03-10'))).ok,
    ).toBe(true)
    await forward('2027-04-10')
    expect(await legislativeConsequence('2027-04-10')).toBe(
      'The commission tied and did not break the tie, so it made no recommendation. The statute gives no outcome when this date passes, and the legislative body must still act on the application.',
    )
  })

  it('says the same after the commission time lapsed', async () => {
    await forward('2027-03-16')
    expect(await legislativeConsequence('2027-03-16')).toBe(
      'The commission did not recommend in time, so it made no recommendation. The statute gives no outcome when this date passes, and the legislative body must still act on the application.',
    )
  })
})
