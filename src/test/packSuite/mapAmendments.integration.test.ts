import { KY_MAP_AMENDMENT_PLAN } from '@packs/ky/scenarios/mapAmendmentCases'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeTestDb, type TestDb } from '@/test/db'
import { useSuiteClock } from '@/test/packSuite/clock'
import { MAP_AMENDMENT_PLANS } from '@/test/packSuite/mapAmendmentCases'
import { suiteCasesWith } from '@/test/packSuite/perPack'
import { expectPin, expectPinSet } from '@/test/packSuite/pins'
import { releaseSuitePack, selectSuitePack } from '@/test/packSuite/selectPack'
import { SUITE_PACKS } from '@/test/packSuite/suitePacks'

const KY_SUITE = SUITE_PACKS.filter((suite) => suite.id === 'ky')[0] as (typeof SUITE_PACKS)[number]
const EXPECTED_PERSISTED: (string | null)[][] = [
  ['ky.ma.post_request_deadline', '2027-03-15', '2027-06-14', 'running', null],
  ['ky.ma.review_window', '2027-03-15', '2027-04-05', 'met', '2027-04-01'],
]
const EXPECTED_DISPLAYED: string[][] = [
  [
    'Time to ask the legislative body to review the recommendation',
    'Recommendation made',
    '2027-03-15',
    '2027-04-05',
    'met',
  ],
  [
    'Legislative body deadline after a review request',
    'Review by the legislative body requested',
    '2027-03-15',
    '2027-06-14',
    'running',
  ],
]

useSuiteClock()
let handle: TestDb
beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  await releaseSuitePack()
  await handle.drop()
})

describe.each(suiteCasesWith(MAP_AMENDMENT_PLANS))('map amendments under %s', (id, suite, plan) => {
  it('pins what staff and the applicant see after the council acts, after the council stays silent, and after a forward without a recommendation', async () => {
    await selectSuitePack(suite)
    const { mapAmendmentPins } = await import('@/test/packSuite/mapAmendments')
    const { suiteWorld } = await import('@/test/packSuite/world')
    const world = await suiteWorld(handle.db, suite)
    const pins = await mapAmendmentPins(handle.db, world, plan)
    for (const pin of pins) await expectPin(id, 'mapAmendments', pin.text, pin.label)
    expectPinSet(
      id,
      'mapAmendments',
      pins.map((pin) => pin.label),
    )
  })
})

describe('map amendment clocks on the runner under Kentucky', () => {
  it('delivers the recommendation and the review request as events and explains each clock', async () => {
    await selectSuitePack(KY_SUITE)
    const { suiteWorld } = await import('@/test/packSuite/world')
    const { kyLifecycleClocks } = await import('@/test/packSuite/kyLifecycleClocks')
    const world = await suiteWorld(handle.db, KY_SUITE)
    const result = await kyLifecycleClocks(handle.db, world, KY_MAP_AMENDMENT_PLAN)
    expect(result.persisted).toEqual(EXPECTED_PERSISTED)
    expect(result.displayed).toEqual(EXPECTED_DISPLAYED)
  })
})
