import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Db } from '@/db/client'
import { applications, clocks } from '@/db/schema'
import { fireAutomaticOutcomes } from '@/features/applications/operationOfLaw'
import { applyTransition } from '@/features/applications/transition'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import { endApplication } from '@/features/portal/endApplication'
import { expireLapsedPermits } from '@/jobs/clocksDaily'
import { makeApplication } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { expectDbError } from '@/test/dbErrors'
import { type LifecycleWorld, makeSiteReview, setupLifecycleWorld } from '@/test/lifecycleFixtures'
import { XX_FIXED_CLOCK_RULE } from '@/test/packs/xx/fixedClock'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import { xxLifecycleWith } from '@/test/packs/xx/lifecycleVariants'
import { XX_AUTOMATIC_CONSEQUENCE } from '@/test/packs/xx/operationOfLaw'
import { addDays, type CivilDate } from '@/types/civilDate'
import { err } from '@/types/result'

const d = (s: string) => s as CivilDate
const signal = new AbortController().signal

const SWEEP_GUARD = xxLifecycleWith((l) => l, {
  rules: [
    ...XX_LIFECYCLE.manifest.rules.map((r) =>
      r.key === 'xx.bp.decision' && r.kind === 'clock'
        ? { ...r, consequence: XX_AUTOMATIC_CONSEQUENCE }
        : r,
    ),
    XX_FIXED_CLOCK_RULE,
  ],
})

let handle: TestDb
let world: LifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupLifecycleWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function insertRunningClock(
  db: Db,
  applicationId: string,
  ruleKey: string,
  due: CivilDate,
): Promise<void> {
  await db.insert(clocks).values({
    applicationId,
    caseKind: 'application',
    caseId: applicationId,
    ruleKey,
    ruleVersion: 1,
    packVersion: '1',
    startEvent: 'application_completed',
    startDate: addDays(due, -21),
    lengthValue: 21,
    lengthUnit: 'days',
    countingMethod: 'stored',
    computedDue: due,
    currentDue: due,
    status: 'running',
    source: 'pack_rule',
  })
}

async function stateOf(db: Db, applicationId: string): Promise<{ state: string }> {
  const [row] = await db
    .select({ state: applications.state })
    .from(applications)
    .where(eq(applications.id, applicationId))
  return { state: row?.state ?? '' }
}

describe('pinning an application to its lifecycle', () => {
  it('pins a site review to its lifecycle and leaves it in draft', async () => {
    const { applicationId } = await makeSiteReview(handle.db, world)
    expect(await loadCaseRow(handle.db, { kind: 'application', id: applicationId })).toMatchObject({
      state: 'draft',
      lifecycleKey: 'xx.review_process',
      lifecycleVersion: 1,
      rowVersion: 1,
    })
  })

  it('pins a building permit to the permit lifecycle', async () => {
    const { applicationId } = await makeApplication(handle.db, world)
    expect(await loadCaseRow(handle.db, { kind: 'application', id: applicationId })).toMatchObject({
      lifecycleKey: 'xx.permit',
      lifecycleVersion: 1,
    })
  })

  it('lets a party delete a pinned draft through the portal', async () => {
    const { applicationId } = await makeSiteReview(handle.db, world)
    const ended = await endApplication(
      handle.db,
      world.applicant,
      { applicationId, expectedRowVersion: 1, ending: 'delete_draft' },
      signal,
    )
    expect(ended.ok).toBe(true)
    expect(await loadCaseRow(handle.db, { kind: 'application', id: applicationId })).toMatchObject({
      state: 'withdrawn',
      rowVersion: 2,
    })
  })

  it('refuses the core transition on a pinned application', async () => {
    const { applicationId } = await makeSiteReview(handle.db, world)
    const moved = await handle.db.transaction((tx) =>
      applyTransition(
        tx,
        world.staff,
        { applicationId, to: 'submitted', expectedRowVersion: 1 },
        signal,
      ),
    )
    expect(moved).toEqual(err('invalid_transition'))
  })

  it('refuses a half pin', async () => {
    const { applicationId } = await makeSiteReview(handle.db, world)
    await expectDbError(
      handle.db
        .update(applications)
        .set({ lifecycleVersion: null })
        .where(eq(applications.id, applicationId)),
      /applications_lifecycle_pin_check/,
    )
  })

  it('names the missing case table', async () => {
    await expect(
      loadCaseRow(handle.db, { kind: 'citation', id: crypto.randomUUID() }),
    ).rejects.toThrow('This case kind has no case table yet')
  })
})

describe('the old sweeps on a pinned application', () => {
  beforeEach(() => {
    setActivePackForTest(SWEEP_GUARD)
  })

  it('keeps the expiry sweep off a pinned application whose state is decided', async () => {
    const { applicationId } = await makeSiteReview(handle.db, world)
    await handle.db
      .update(applications)
      .set({ state: 'decided' })
      .where(eq(applications.id, applicationId))
    await insertRunningClock(handle.db, applicationId, 'xx.fixed.clock', d('2027-02-01'))
    expect(
      await handle.db.transaction((tx) => expireLapsedPermits(tx, d('2027-03-01'), signal)),
    ).toEqual([])
    expect(await stateOf(handle.db, applicationId)).toMatchObject({ state: 'decided' })
  })

  it('keeps the operation-of-law sweep off a pinned application whose state is under_review', async () => {
    const { applicationId } = await makeSiteReview(handle.db, world)
    await handle.db
      .update(applications)
      .set({ state: 'under_review' })
      .where(eq(applications.id, applicationId))
    await insertRunningClock(handle.db, applicationId, 'xx.bp.decision', d('2027-02-01'))
    const swept = await handle.db.transaction((tx) =>
      fireAutomaticOutcomes(tx, d('2027-03-01'), signal),
    )
    expect(swept.fired).toEqual([])
    expect(swept.failures).toEqual([])
    expect(await stateOf(handle.db, applicationId)).toMatchObject({ state: 'under_review' })
  })
})
