import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordDetermination } from '@/features/determinations/record'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import {
  clockRows,
  completedMapAmendment,
  heldCommissionHearing,
  recommend,
  runDaily,
} from '@/test/mapAmendmentSteps'
import { XX_EXEMPTING_DETERMINATION } from '@/test/packs/xx/followUps'
import { XX_MAP_AMENDMENT_EXEMPT } from '@/test/packs/xx/mapAmendmentExempt'

const signal = new AbortController().signal
const C1 = { code: 'C1', text: 'Buffer the north line.', precedent: false }
let handle: TestDb
let world: MapAmendmentWorld

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT_EXEMPT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the restriction certificate when the determination exempts the approval', () => {
  it('starts no certificate for an approval with conditions answered inside', async () => {
    const app = await completedMapAmendment(handle.db, world)
    const recorded = await recordDetermination(
      handle.db,
      world.staff,
      {
        applicationId: app,
        key: XX_EXEMPTING_DETERMINATION,
        answer: 'inside',
        reason: '',
        supplierKey: null,
      },
      signal,
    )
    expect(recorded.ok).toBe(true)
    const { hearingId } = await heldCommissionHearing(handle.db, world, app)
    await recommend(handle.db, world, app, hearingId, {
      result: 'approve_with_conditions',
      conditions: [C1],
    })
    await runDaily(handle.db, '2027-06-09')
    expect(await clockRows(handle.db, app, 'xx.ma.certificate')).toEqual([])
  })
})
