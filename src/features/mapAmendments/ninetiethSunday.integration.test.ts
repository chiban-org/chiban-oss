import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { liveFiredOutcome } from '@/features/applications/firedOutcomes'
import { recordLegislativeAction } from '@/features/mapAmendments/recordLegislativeAction'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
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
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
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
    const acted = await recordLegislativeAction(
      handle.db,
      world.staff,
      {
        applicationId: app,
        votedOn: d('2027-06-14'),
        result: 'adopted',
        path: 'adopted_recommendation',
        conditions: [],
        findings: '',
        planFinding: 'agrees_with_plan',
        votesYes: 5,
        votesNo: 2,
        bodySize: 7,
      },
      signal,
      at('2027-06-14'),
    )
    expect(acted.ok).toBe(true)
  })

  it('fires on Tuesday with the Sunday as the legal date and the court window from Sunday', async () => {
    const other = await votedMonday()
    await runDaily(handle.db, '2027-06-15')
    expect(await liveFiredOutcome(handle.db, other)).toMatchObject({
      dueOn: '2027-06-14',
      firedOn: '2027-06-15',
      legalEffectiveOn: '2027-06-13',
    })
    expect(await nodesOf(handle.db, other)).toEqual([
      expect.objectContaining({ occurredOn: '2027-06-13' }),
    ])
    expect(await clockRows(handle.db, other, 'xx.appeal.map_court')).toMatchObject([
      { startDate: '2027-06-13', currentDue: '2027-07-13' },
    ])
  })
})
