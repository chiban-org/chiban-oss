import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { caseLetterWords } from '@/features/lifecycle/readers/caseLetterWords'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { forward, requestReview } from '@/test/mapAmendmentMoves'
import {
  at,
  completedMapAmendment,
  heldCommissionHearing,
  recommend,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'

let handle: TestDb
let world: MapAmendmentWorld

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function recommended(regime: string) {
  await publishLocalOptions(handle.db, world.admin, { map_amendment_regime: regime })
  const id = await completedMapAmendment(handle.db, world)
  const { hearingId } = await heldCommissionHearing(handle.db, world, id)
  await recommend(
    handle.db,
    world,
    id,
    hearingId,
    regime === 'krs_100_2111' ? { votedOn: '2027-05-04' } : {},
  )
  return id
}

describe('the words of the transmittal letter', () => {
  it('has nothing to say before a recommendation', async () => {
    const id = await completedMapAmendment(handle.db, world)
    expect(await caseLetterWords(handle.db, id)).toEqual({
      recommendationLine: '',
      legislativeLine: '',
    })
  })

  it('tells the body its deadline when it must act within the days', async () =>
    expect(await caseLetterWords(handle.db, await recommended('krs_100_211'))).toEqual({
      recommendationLine:
        'The recommendation and the record of the proceeding are transmitted with this letter.',
      legislativeLine: 'The legislative body must take final action by June 8, 2027.',
    }))

  it('says the recommendation becomes final unless review is asked for under the alternative regime', async () => {
    const words = await caseLetterWords(handle.db, await recommended('krs_100_2111'))
    expect(words.legislativeLine).toBe(
      'The recommendation becomes final unless review by the legislative body is asked for by May 25, 2027.',
    )
  })

  it('records the request once review is asked for', async () => {
    const id = await recommended('krs_100_2111')
    expect((await requestReview(handle.db, world, id, '2027-05-20')).ok).toBe(true)
    expect((await caseLetterWords(handle.db, id)).legislativeLine).toBe(
      'Review by the legislative body was asked for on May 20, 2027.',
    )
  })

  it('says the commission forwarded the case without a recommendation', async () => {
    const id = await completedMapAmendment(handle.db, world)
    expect((await forward(handle.db, world, id, '2027-03-15', at('2027-03-16'))).ok).toBe(true)
    const words = await caseLetterWords(handle.db, id)
    expect(words.recommendationLine).toBe(
      'The commission forwards this case without a recommendation. The record of the proceeding is transmitted with this letter.',
    )
  })
})
