import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadMapAmendmentPanel } from '@/features/mapAmendments/panelView'
import {
  recordForwardWithoutRecommendation,
  recordRecommendation,
} from '@/features/mapAmendments/recordRecommendation'
import { recordTransmittal } from '@/features/mapAmendments/transmittal'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { at, completedMapAmendment, heldCommissionHearing } from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const SPLIT = { for: 4, against: 2, abstain: 0, members: [] }
let handle: TestDb
let world: MapAmendmentWorld
let app: string
let hearingId: string

function approve() {
  return recordRecommendation(
    handle.db,
    world.staff,
    {
      applicationId: app,
      result: 'approve',
      hearingId,
      votedOn: d('2027-03-10'),
      conditions: [],
      findings: 'The rezoning agrees with the plan.',
      planFinding: 'agrees_with_plan',
      evidenceSummary: 'Staff report and two speakers.',
      votes: SPLIT,
    },
    signal,
    at('2027-03-10'),
  )
}

function legislativeWait(when: string) {
  return loadMapAmendmentPanel(handle.db, world.staff, app, signal, at(when)).then(
    (panel) => panel?.legislativeWait,
  )
}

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

describe('the legislative body wait on the map amendment panel', () => {
  it('is absent while the commission has not made its recommendation', async () => {
    expect(await legislativeWait('2027-03-09')).toBeNull()
  })

  it('names the legislative board once the recommendation is recorded', async () => {
    expect((await approve()).ok).toBe(true)
    const wait = await legislativeWait('2027-03-11')
    expect(wait).toEqual({ boardName: 'Vellmora Council', transmitted: false })
  })

  it('names the legislative board once the case is forwarded without a recommendation', async () => {
    const forwarded = await recordForwardWithoutRecommendation(
      handle.db,
      world.staff,
      { applicationId: app },
      signal,
      at('2027-03-20'),
    )
    expect(forwarded.ok).toBe(true)
    expect(await legislativeWait('2027-03-20')).toEqual({
      boardName: 'Vellmora Council',
      transmitted: false,
    })
  })

  it('moves to the final action once the transmittal is recorded', async () => {
    expect((await approve()).ok).toBe(true)
    const sent = await recordTransmittal(
      handle.db,
      world.staff,
      { applicationId: app, transmittedOn: d('2027-03-12') },
      signal,
      at('2027-03-12'),
    )
    expect(sent.ok).toBe(true)
    expect(await legislativeWait('2027-03-13')).toEqual({
      boardName: 'Vellmora Council',
      transmitted: true,
    })
  })
})
