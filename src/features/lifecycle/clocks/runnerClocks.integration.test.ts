import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { startClocksFor } from '@/features/clocks/startClocks'
import { scheduleHearing } from '@/features/hearings/hearings'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { adopt, recommendMove, requestReview, transmitOn } from '@/test/mapAmendmentMoves'
import {
  clockRows,
  clockStatus,
  completedMapAmendment,
  heldCommissionHearing,
  landBoardMeeting,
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

const dates = async (app: string, key: string) =>
  (await clockRows(handle.db, app, key)).map((c) => ({
    startDate: c.startDate,
    currentDue: c.currentDue,
  }))

async function regimeCase(): Promise<string> {
  await publishLocalOptions(handle.db, world.admin, {
    map_amendment_regime: 'krs_100_2111',
    map_amendment_post_request_deadline: true,
  })
  return await completedMapAmendment(handle.db, world)
}

describe('clocks on a runner case', () => {
  it('counts an anchored clock from its own start when the anchor never occurred', async () => {
    const app = await regimeCase()
    await handle.db.transaction((tx) =>
      startClocksFor(tx, app, 'xx.review_requested', '2027-05-20' as CivilDate, signal),
    )
    expect(await dates(app, 'xx.ma.post_request_deadline')).toEqual([
      { startDate: '2027-05-20', currentDue: '2027-08-18' },
    ])
  })

  it('counts an anchored clock from the anchor event', async () => {
    const app = await regimeCase()
    const { hearingId } = await heldCommissionHearing(handle.db, world, app)
    await recommendMove(handle.db, world, app, hearingId, { votedOn: '2027-05-04' })
    await requestReview(handle.db, world, app, '2027-05-20')
    expect(await dates(app, 'xx.ma.post_request_deadline')).toEqual([
      { startDate: '2027-05-04', currentDue: '2027-08-02' },
    ])
  })

  it('meets the 90-day clock by the final action and starts the follow-up from it', async () => {
    const app = await completedMapAmendment(handle.db, world)
    const { hearingId } = await heldCommissionHearing(handle.db, world, app)
    const conditions = [{ code: 'c1', text: 'Plant trees.', precedent: false }]
    await recommendMove(handle.db, world, app, hearingId, { conditions })
    await transmitOn(handle.db, world, app, '2027-03-20')
    expect((await adopt(handle.db, world, app, { votedOn: '2027-05-20', conditions })).ok).toBe(
      true,
    )
    expect(await clockStatus(handle.db, app, 'xx.ma.legislative')).toEqual({
      status: 'met',
      metOn: '2027-05-20',
    })
    expect(await dates(app, 'xx.final.probe')).toEqual([
      { startDate: '2027-05-20', currentDue: '2027-06-21' },
    ])
  })

  it('schedules the commission hearing in commission review', async () => {
    const app = await completedMapAmendment(handle.db, world)
    const meetingId = await landBoardMeeting(handle.db, '2027-03-10')
    const scheduled = await scheduleHearing(
      handle.db,
      world.staff,
      { applicationId: app, meetingId, kind: 'public_hearing' },
      signal,
    )
    expect(scheduled.ok).toBe(true)
  })
})
