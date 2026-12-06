import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { firedMoveOf } from '@/features/lifecycle/readers/outcomeMoves'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { clocksDailyJob } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import { makeTestDb, type TestDb } from '@/test/db'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { blockedOrSettled, heldBeforeCommit } from '@/test/lockWait'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { requestReview } from '@/test/mapAmendmentMoves'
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
  await recommend(handle.db, world, id, hearingId, { votedOn: '2027-05-04' })
  return id
}

describe('the production daily job beside a timely review request', () => {
  it('lets the job wait for the request to commit and then fire nothing', async () => {
    const app = await recommendedUnderTheRegime()
    const held = heldBeforeCommit(handle.db)
    const request = requestReview(held.db, world, app, '2027-05-24', at('2027-05-26'))
    await held.written
    const sweep = runJob(handle.db, clocksDailyJob, { today: d('2027-05-26') }, signal)
    await blockedOrSettled(handle.db, sweep)
    held.commit()
    const [swept, requested] = await Promise.allSettled([sweep, request])
    expect(swept).toMatchObject({ status: 'fulfilled', value: { ok: true } })
    expect(requested).toMatchObject({ status: 'fulfilled', value: { ok: true } })
    const moves = (await caseTransitionsFor(handle.db, { kind: 'application', id: app })).map(
      (t) => t.transitionKey,
    )
    expect(moves).toContain('request_review')
    expect(moves).not.toContain('commission_final')
    expect(await firedMoveOf(handle.db, { kind: 'application', id: app })).toBeNull()
    expect(await clockRows(handle.db, app, 'xx.ma.review_window')).toMatchObject([
      { status: 'met', metOn: '2027-05-24' },
    ])
  })
})
