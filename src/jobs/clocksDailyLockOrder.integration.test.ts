import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fireAutomaticOutcomes } from '@/features/applications/operationOfLaw'
import { recordReviewRequest } from '@/features/mapAmendments/reviewRequest'
import { setActivePackForTest } from '@/features/packs/registry'
import { markOverdue } from '@/jobs/clocksDaily'
import { makeTestDb, type TestDb } from '@/test/db'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { blockedOrSettled } from '@/test/lockWait'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import {
  at,
  clockRows,
  completedMapAmendment,
  heldCommissionHearing,
  recommend,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: MapAmendmentWorld

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(XX_MAP_AMENDMENT)
  world = await setupMapAmendmentWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function recommendedUnderTheRegime(): Promise<string> {
  await publishLocalOptions(handle.db, world.admin, { map_amendment_regime: 'krs_100_2111' })
  const id = await completedMapAmendment(handle.db, world)
  const { hearingId } = await heldCommissionHearing(handle.db, world, id)
  await recommend(handle.db, world, id, hearingId)
  return id
}

describe('the daily sweep beside a timely review request', () => {
  it('lets the sweep that marks the review window overdue and the request both finish', async () => {
    const app = await recommendedUnderTheRegime()
    let marked: () => void = () => undefined
    let resume: () => void = () => undefined
    const markedOverdue = new Promise<void>((resolve) => {
      marked = resolve
    })
    const resumed = new Promise<void>((resolve) => {
      resume = resolve
    })
    const sweep = handle.db.transaction(async (tx) => {
      await markOverdue(tx, d('2027-04-01'))
      marked()
      await resumed
      return await fireAutomaticOutcomes(tx, d('2027-04-01'), signal)
    })
    await markedOverdue
    const request = recordReviewRequest(
      handle.db,
      world.staff,
      {
        applicationId: app,
        filedOn: d('2027-03-30'),
        requestedBy: 'aggrieved_person',
        requesterName: 'Rowan Hale',
      },
      signal,
      at('2027-04-01'),
    )
    await blockedOrSettled(handle.db, request)
    resume()
    const [swept, requested] = await Promise.allSettled([sweep, request])
    expect(swept).toMatchObject({ status: 'fulfilled' })
    expect(requested).toMatchObject({ status: 'fulfilled', value: { ok: true } })
    expect(await clockRows(handle.db, app, 'xx.ma.review_window')).toMatchObject([
      { status: 'met', metOn: '2027-03-30' },
    ])
  })
})
