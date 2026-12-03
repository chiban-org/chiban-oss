import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordForwardWithoutRecommendation } from '@/features/mapAmendments/recordRecommendation'
import { recordReviewRequest } from '@/features/mapAmendments/reviewRequest'
import { transmittalWordsOf } from '@/features/mapAmendments/transmittalWords'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import {
  at,
  completedMapAmendment,
  heldCommissionHearing,
  recommend,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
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
    expect(await transmittalWordsOf(handle.db, id)).toEqual({
      recommendationLine: '',
      legislativeLine: '',
    })
  })

  it('tells the body its deadline when it must act within the days', async () => {
    const words = await transmittalWordsOf(handle.db, await recommended('krs_100_211'))
    expect(words.recommendationLine).toContain('The recommendation and the record')
    expect(words.legislativeLine).toMatch(/^The legislative body must take final action by /)
  })

  it('says the recommendation becomes final unless review is asked for under the alternative regime', async () => {
    const words = await transmittalWordsOf(handle.db, await recommended('krs_100_2111'))
    expect(words.legislativeLine).toMatch(/^The recommendation becomes final unless review/)
    expect(words.legislativeLine).not.toContain('must take final action')
  })

  it('records the request once review is asked for', async () => {
    const id = await recommended('krs_100_2111')
    const asked = await recordReviewRequest(
      handle.db,
      world.staff,
      {
        applicationId: id,
        filedOn: '2027-05-20' as CivilDate,
        requestedBy: 'aggrieved_person',
        requesterName: 'Rowan Hale',
      },
      signal,
      at('2027-05-20'),
    )
    expect(asked.ok).toBe(true)
    const words = await transmittalWordsOf(handle.db, id)
    expect(words.legislativeLine).toBe(
      'Review by the legislative body was asked for on May 20, 2027.',
    )
  })

  it('says the commission forwarded the case without a recommendation', async () => {
    const id = await completedMapAmendment(handle.db, world)
    await heldCommissionHearing(handle.db, world, id)
    const forwarded = await recordForwardWithoutRecommendation(
      handle.db,
      world.staff,
      { applicationId: id },
      signal,
      at('2027-03-16'),
    )
    expect(forwarded.ok).toBe(true)
    const words = await transmittalWordsOf(handle.db, id)
    expect(words.recommendationLine).toContain('forwards this case without a recommendation')
    expect(words.recommendationLine).not.toContain('The recommendation and the record')
  })
})
