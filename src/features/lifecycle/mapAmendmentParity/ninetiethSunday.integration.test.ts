import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { firedMoveOf } from '@/features/lifecycle/readers/outcomeMoves'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { adopt } from '@/test/mapAmendmentMoves'
import {
  at,
  clockRows,
  completedMapAmendment,
  heldCommissionHearing,
  nodesOf,
  recommend,
  runDaily,
  transmit,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'

let handle: TestDb
let world: MapAmendmentWorld
let app: string

async function votedMonday(): Promise<string> {
  const id = await completedMapAmendment(handle.db, world)
  const { hearingId } = await heldCommissionHearing(handle.db, world, id)
  await recommend(handle.db, world, id, hearingId, { votedOn: '2027-03-15' })
  return id
}

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
  app = await votedMonday()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the 90th day on a Sunday', () => {
  it('rolls the last day to Monday and accepts a Monday vote', async () => {
    expect(await clockRows(handle.db, app, 'xx.ma.legislative')).toMatchObject([
      { startDate: '2027-03-15', currentDue: '2027-06-14' },
    ])
    await transmit(handle.db, world, app)
    expect(
      (await adopt(handle.db, world, app, { votedOn: '2027-06-14', now: at('2027-06-14') })).ok,
    ).toBe(true)
  })

  it('fires on Tuesday with the Sunday as the legal date and the court window from Sunday', async () => {
    const other = await votedMonday()
    await runDaily(handle.db, '2027-06-15')
    expect(await firedMoveOf(handle.db, { kind: 'application', id: other })).toMatchObject({
      dueOn: '2027-06-14',
      firedOn: '2027-06-15',
      effectiveOn: '2027-06-13',
    })
    expect(await nodesOf(handle.db, other)).toEqual([
      expect.objectContaining({ occurredOn: '2027-06-13' }),
    ])
    expect(await clockRows(handle.db, other, 'xx.appeal.map_court')).toMatchObject([
      { startDate: '2027-06-13', currentDue: '2027-07-13' },
    ])
  })
})
