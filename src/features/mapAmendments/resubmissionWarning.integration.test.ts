import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications, operationOfLawOutcomes, projects } from '@/db/schema'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
import { resubmissionWarning } from '@/features/mapAmendments/resubmissionWarning'
import { setActivePackForTest } from '@/features/packs/registry'
import { submitBoardApplication } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { XX_MA_TYPE_KEY } from '@/test/packs/xx/mapAmendmentRules'
import { makeParcel } from '@/test/parcels'

const signal = new AbortController().signal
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

async function deniedEarlier(decidedOn: string, projectId = world.projectId): Promise<string> {
  const id = await submitBoardApplication(handle.db, world, XX_MA_TYPE_KEY, '2024-10-01')
  await handle.db
    .update(applications)
    .set({ state: 'denied', decidedOn, number: 'MA-2026-0003', projectId })
    .where(eq(applications.id, id))
  return id
}

async function deniedByLaw(firedOn: string, legalEffectiveOn: string): Promise<void> {
  const id = await deniedEarlier(firedOn)
  await handle.db.insert(operationOfLawOutcomes).values({
    applicationId: id,
    ruleKey: 'xx.ma.review_window',
    ruleVersion: 1,
    trigger: 'automatic',
    result: 'recommendation_final',
    dueOn: firedOn,
    firedOn,
    legalEffectiveOn,
  })
}

async function ctx(setUp: () => Promise<void>, barOn = true): Promise<ApplicationContext> {
  await setUp()
  await publishLocalOptions(handle.db, world.admin, { map_amendment_resubmission_bar: barOn })
  const id = await submitBoardApplication(handle.db, world, XX_MA_TYPE_KEY, '2027-01-11')
  const app = await loadApplicationContext(handle.db, id, signal)
  if (app === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no application')
  return app
}

const filed20270111 = async () => {
  await deniedEarlier('2026-06-01')
}
const deniedLongAgo = async () => {
  await deniedEarlier('2024-12-01')
}
async function otherParcel(): Promise<void> {
  const parcelId = await makeParcel(handle.db, [])
  const [project] = await handle.db
    .insert(projects)
    .values({ parcelId, title: 'Elsewhere', createdBy: world.staff.userId })
    .returning({ id: projects.id })
  await deniedEarlier('2026-06-01', project?.id ?? '')
}

describe('the resubmission bar warning', () => {
  it('warns about a denial on the same parcel within the bar', async () =>
    expect(await resubmissionWarning(handle.db, await ctx(filed20270111))).toBe(
      "A map amendment on this parcel was denied on June 1, 2026 (MA-2026-0003). The town's ordinance may bar an identical amendment for two years (Vellmora Code 9). Filing is not blocked.",
    ))

  it('says nothing when the option is off', async () =>
    expect(await resubmissionWarning(handle.db, await ctx(filed20270111, false))).toBeNull())

  it('says nothing for a denial on another parcel', async () =>
    expect(await resubmissionWarning(handle.db, await ctx(otherParcel))).toBeNull())

  it('says nothing for a denial 25 months earlier', async () =>
    expect(await resubmissionWarning(handle.db, await ctx(deniedLongAgo))).toBeNull())

  it('dates a denial by operation of law from its legal effective date', async () =>
    expect(
      await resubmissionWarning(
        handle.db,
        await ctx(() => deniedByLaw('2026-06-23', '2026-06-01')),
      ),
    ).toBe(
      "A map amendment on this parcel was denied on June 1, 2026 (MA-2026-0003). The town's ordinance may bar an identical amendment for two years (Vellmora Code 9). Filing is not blocked.",
    ))

  it('counts the bar from the legal effective date, not the firing date', async () =>
    expect(
      await resubmissionWarning(
        handle.db,
        await ctx(() => deniedByLaw('2025-01-15', '2024-12-20')),
      ),
    ).toBeNull())
})
