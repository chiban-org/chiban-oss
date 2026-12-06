import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, expect } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications, clocks, documents } from '@/db/schema'
import { recordDecisionNotice } from '@/features/applications/decisionNotice'
import { fireAutomaticOutcomes } from '@/features/applications/operationOfLaw'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { startClocksFor } from '@/features/clocks/startClocks'
import { moveApplication } from '@/features/lifecycle/kinds/applicationMoves'
import { requireTargetMove } from '@/features/lifecycle/kinds/targetPurpose'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_OPERATION_OF_LAW } from '@/test/packs/xx/operationOfLaw'
import { signedOffReview } from '@/test/reviewFixtures'
import { addDays, type CivilDate } from '@/types/civilDate'

export const signal = new AbortController().signal
export const d = (s: string) => s as CivilDate
export const RULE = 'xx.bp.decision'
export const STARTED = d('2027-03-01')
export const DUE = addDays(STARTED, 21)
export const DAY_AFTER = addDays(DUE, 1)
export const NOW = new Date('2027-04-15T15:00:00Z')

const current: { handle: TestDb | null; world: PermitWorld | null } = { handle: null, world: null }

function liveOf<T extends object>(read: () => T | null): T {
  return new Proxy({} as T, {
    get: (_, key) => {
      const target = read()
      if (target === null)
        throw new AppError(ErrorIds.DB_INVARIANT, 'setupRefusalWorld() has not run yet')
      return Reflect.get(target, key) as unknown
    },
  })
}

export const handle = liveOf(() => current.handle)
export const world = liveOf(() => current.world)

export function setupRefusalWorld(): void {
  beforeEach(async () => {
    current.handle = await makeTestDb()
    current.world = await setupPermitWorld(current.handle.db)
    setActivePackForTest(XX_OPERATION_OF_LAW)
    await saveAndPublish(
      handle.db,
      world.admin,
      'application_type',
      'BPX',
      appTypeBody({
        key: 'BPX',
        prefix: 'BX',
        classification: 'xx.building_permit',
        bindings: [RULE],
      }),
    )
  })
  afterEach(async () => {
    setActivePackForTest(null)
    await handle.drop()
  })
}

export async function clockedApp(
  state: 'submitted' | 'under_review' | 'decided' | 'issued' = 'under_review',
) {
  const app = await makeApplication(handle.db, world, { state }, NOW, 'BPX')
  await handle.db.transaction((tx) =>
    startClocksFor(tx, app.applicationId, 'application_completed', STARTED, signal),
  )
  return app
}

export async function clockOf(applicationId: string) {
  const rows = await handle.db.select().from(clocks).where(clocksOfApplication(applicationId))
  return rows.find((c) => c.ruleKey === RULE)
}

export async function appOf(applicationId: string) {
  const [row] = await handle.db
    .select()
    .from(applications)
    .where(eq(applications.id, applicationId))
  return row
}

export async function noticeDocument(applicationId: string) {
  const [doc] = await handle.db
    .insert(documents)
    .values({
      recordKind: 'application',
      recordId: applicationId,
      title: 'Decision notice',
      docKind: 'attachment',
      createdByKind: 'system',
    })
    .returning({ id: documents.id })
  return doc?.id ?? ''
}

export async function record(applicationId: string, mailedOn: string) {
  return await recordDecisionNotice(
    handle.db,
    world.staff,
    { applicationId, documentId: await noticeDocument(applicationId), mailedOn: d(mailedOn) },
    signal,
    NOW,
  )
}

export const sweep = (today: CivilDate) =>
  handle.db.transaction(async (tx) => {
    const { failures, noOutcome, feesDeferred, ...rest } = await fireAutomaticOutcomes(
      tx,
      today,
      signal,
    )
    expect({ failures, noOutcome, feesDeferred }).toEqual({
      failures: [],
      noOutcome: [],
      feesDeferred: [],
    })
    return rest
  })

export async function issue(applicationId: string) {
  await signedOffReview(handle.db, world, applicationId, signal)
  for (const to of ['decided', 'issued'] as const) {
    const row = await appOf(applicationId)
    const moved = await handle.db.transaction((tx) =>
      moveApplication(
        tx,
        world.staff,
        {
          applicationId,
          ...requireTargetMove(to),
          expectedRowVersion: row?.rowVersion ?? 0,
          effectiveOn: d('2027-03-10'),
        },
        signal,
        NOW,
      ),
    )
    expect(moved.ok).toBe(true)
  }
}
