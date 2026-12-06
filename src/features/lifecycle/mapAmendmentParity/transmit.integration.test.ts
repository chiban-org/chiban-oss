import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  type MapAmendmentWorld,
  setupMapAmendmentWorld,
  stateOf,
} from '@/test/mapAmendmentFixtures'
import { transmitOn } from '@/test/mapAmendmentMoves'
import {
  completedMapAmendment,
  heldCommissionHearing,
  recommend,
  runDaily,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'

let handle: TestDb
let world: MapAmendmentWorld
let app: string
let hearingId: string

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

describe('the transmittal on the runner', () => {
  it('moves a recommended case to the legislative body', async () => {
    await recommend(handle.db, world, app, hearingId)
    expect((await transmitOn(handle.db, world, app, '2027-03-20')).ok).toBe(true)
    expect(await stateOf(handle.db, app)).toMatchObject({
      state: 'with_legislative_body',
      substep: 'with_legislative_body',
    })
  })

  it('refuses a transmittal dated before the recommendation', async () => {
    await recommend(handle.db, world, app, hearingId)
    expect(errorOf(await transmitOn(handle.db, world, app, '2027-03-09'))).toBe('date_out_of_range')
  })

  it('refuses a transmittal while only a tie is recorded', async () => {
    await recommend(handle.db, world, app, hearingId, { result: 'tie' })
    expect(errorOf(await transmitOn(handle.db, world, app, '2027-03-20'))).toBe(
      'invalid_transition',
    )
  })

  it('refuses a second transmittal', async () => {
    await recommend(handle.db, world, app, hearingId)
    await transmitOn(handle.db, world, app, '2027-03-20')
    expect(errorOf(await transmitOn(handle.db, world, app, '2027-03-21'))).not.toBeNull()
  })

  it('records a transmittal on a case whose outcome already fired, without a substep', async () => {
    await recommend(handle.db, world, app, hearingId)
    await runDaily(handle.db, '2027-06-09')
    const late = await transmitOn(handle.db, world, app, '2027-03-20', 'transmit_late')
    expect(late.ok).toBe(true)
    expect(await stateOf(handle.db, app)).toMatchObject({ state: 'final_by_law', substep: null })
  })
})
