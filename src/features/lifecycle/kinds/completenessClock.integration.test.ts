import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, clocks } from '@/db/schema'
import { markComplete } from '@/features/building/completeness'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { filedCase, playTo, publishReviewlessPermit } from '@/test/laterCallerFixtures'
import { XX_PACK } from '@/test/packs/xx'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const DECISION_CLOCK = 'xx.bp.decision'

let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_PACK)
  await publishReviewlessPermit(handle.db, world)
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function decisionClocks(target: CaseRef) {
  return await handle.db
    .select({ status: clocks.status, startDate: clocks.startDate })
    .from(clocks)
    .where(and(eq(clocks.caseId, target.id), eq(clocks.ruleKey, DECISION_CLOCK)))
}

async function completedDateOf(target: CaseRef) {
  const [row] = await handle.db
    .select({ completedDate: applications.completedDate, state: applications.state })
    .from(applications)
    .where(eq(applications.id, target.id))
  return row
}

describe('the decision clock of a pinned permit, as on core states', () => {
  it('starts when staff find the application complete', async () => {
    const permit = await filedCase(handle.db, world, 'REV')
    const marked = await markComplete(
      handle.db,
      world.staff,
      { applicationId: permit.id, completedDate: '2027-03-03' as CivilDate },
      signal,
      at('2027-03-03'),
    )
    expect(marked).toMatchObject({ ok: true })
    expect(await completedDateOf(permit)).toEqual({
      completedDate: '2027-03-03',
      state: 'under_review',
    })
    expect(await decisionClocks(permit)).toEqual([{ status: 'running', startDate: '2027-03-03' }])
  })

  it('does not start on a move into review that records no completeness finding', async () => {
    const permit = await filedCase(handle.db, world, 'REV')
    await playTo(handle.db, world, permit, ['complete'])
    expect(await completedDateOf(permit)).toEqual({ completedDate: null, state: 'under_review' })
    expect(await decisionClocks(permit)).toEqual([])
  })
})
