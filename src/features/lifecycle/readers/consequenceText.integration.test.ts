import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { consequenceText } from '@/features/lifecycle/readers/consequenceText'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { forward, recommendMove, tieVote } from '@/test/mapAmendmentMoves'
import {
  at,
  completedMapAmendment,
  heldCommissionHearing,
  runDaily,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'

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

const legislativeClockOf = (caseId: string) => ({
  caseKind: 'application' as const,
  caseId,
  ruleKey: 'xx.ma.legislative',
})

describe('the council deadline when the commission made no recommendation', () => {
  it('says nothing becomes final after an unbroken tie and the council must still act', async () => {
    const { hearingId } = await heldCommissionHearing(handle.db, world, app)
    expect((await tieVote(handle.db, world, app, hearingId, '2027-03-10')).ok).toBe(true)
    await runDaily(handle.db, '2027-04-10')
    expect((await forward(handle.db, world, app, '2027-04-09', at('2027-04-10'))).ok).toBe(true)
    expect(await consequenceText(handle.db, legislativeClockOf(app))).toBe(
      'The commission tied and did not break the tie, so it made no recommendation. The statute gives no outcome when this date passes, and the legislative body must still act on the application.',
    )
  })

  it('says the same after the commission time lapsed', async () => {
    await runDaily(handle.db, '2027-03-16')
    expect((await forward(handle.db, world, app, '2027-03-15', at('2027-03-16'))).ok).toBe(true)
    expect(await consequenceText(handle.db, legislativeClockOf(app))).toBe(
      'The commission did not recommend in time, so it made no recommendation. The statute gives no outcome when this date passes, and the legislative body must still act on the application.',
    )
  })

  it('gives nothing for a recommended case', async () => {
    const { hearingId } = await heldCommissionHearing(handle.db, world, app)
    expect((await recommendMove(handle.db, world, app, hearingId)).ok).toBe(true)
    expect(await consequenceText(handle.db, legislativeClockOf(app))).toBeNull()
  })
})
