import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { loadApplicationContext } from '@/features/applications/context'
import { loadDecisionNotice } from '@/features/applications/decisionNoticeView'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import {
  completedMapAmendment,
  heldCommissionHearing,
  recommend,
  runDaily,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'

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

describe('a disapproval recommendation that becomes final by operation of law', () => {
  it('still reads as final, not as a refusal by silence', async () => {
    const app = await completedMapAmendment(handle.db, world)
    const { hearingId } = await heldCommissionHearing(handle.db, world, app)
    await recommend(handle.db, world, app, hearingId, { result: 'disapprove', conditions: [] })
    await runDaily(handle.db, '2027-06-09')
    const context = await loadApplicationContext(handle.db, app, signal)
    if (context === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no application')
    expect(await loadDecisionNotice(handle.db, context)).toMatchObject({
      finalOn: '2027-06-08',
      refusedOn: null,
    })
  })
})
