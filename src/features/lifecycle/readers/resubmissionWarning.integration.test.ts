import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications, projects } from '@/db/schema'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
import { runnerResubmissionWarning } from '@/features/lifecycle/readers/resubmissionWarning'
import { recordCaseTransition } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { submitBoardApplication } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { XX_MA_TYPE_KEY } from '@/test/packs/xx/mapAmendmentRules'
import { makeParcel } from '@/test/parcels'

const signal = new AbortController().signal
const WARNING =
  "A map amendment on this parcel was denied on June 1, 2026 (MA-2026-0003). The town's ordinance may bar an identical amendment for two years (Vellmora Code 9). Filing is not blocked."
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

interface Earlier {
  decidedOn: string
  firedOn?: string
  transitionKey?: string
  superseded?: boolean
  projectId?: string
}

async function deniedEarlier(input: Earlier): Promise<string> {
  const id = await submitBoardApplication(handle.db, world, XX_MA_TYPE_KEY, '2024-10-01')
  await handle.db
    .update(applications)
    .set({
      state: 'denied',
      stateCategory: 'closed_denied',
      number: 'MA-2026-0003',
      projectId: input.projectId ?? world.projectId,
    })
    .where(eq(applications.id, id))
  const [row] = await handle.db.select().from(applications).where(eq(applications.id, id))
  await handle.db.transaction(async (tx) => {
    const made = await recordCaseTransition(tx, {
      caseKind: 'application',
      caseId: id,
      lifecycleKey: row?.lifecycleKey ?? '',
      lifecycleVersion: row?.lifecycleVersion ?? 1,
      transitionKey: input.transitionKey ?? 'final_action',
      fromState: 'with_legislative_body',
      toState: 'denied',
      outcome: 'denied',
      stepType: 'body_vote',
      payload: {},
      decidedBy: { kind: 'reserved', actor: 'operation_of_law' },
      recordedBy: null,
      effectiveOn: input.decidedOn as never,
      settingVersions: {},
      recordedAt: new Date(`${input.decidedOn}T12:00:00Z`),
      firedOn: (input.firedOn ?? null) as never,
    })
    if (input.superseded === true) {
      await tx.execute(
        (await import('drizzle-orm'))
          .sql`update case_transitions set superseded_at = now() where id = ${made.id}`,
      )
    }
  })
  return id
}

async function ctx(setUp: () => Promise<unknown>, barOn = true): Promise<ApplicationContext> {
  await setUp()
  await publishLocalOptions(handle.db, world.admin, { map_amendment_resubmission_bar: barOn })
  const id = await submitBoardApplication(handle.db, world, XX_MA_TYPE_KEY, '2027-01-11')
  const app = await loadApplicationContext(handle.db, id, signal)
  if (app === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no application')
  return app
}

const warn = (app: ApplicationContext) => runnerResubmissionWarning(handle.db, app)

describe('the resubmission bar read from the operative denial', () => {
  it('warns about a denial on the same parcel within the bar', async () =>
    expect(await warn(await ctx(() => deniedEarlier({ decidedOn: '2026-06-01' })))).toBe(WARNING))

  it('says nothing when the option is off', async () =>
    expect(
      await warn(await ctx(() => deniedEarlier({ decidedOn: '2026-06-01' }), false)),
    ).toBeNull())

  it('says nothing for a denial on another parcel', async () => {
    const setUp = async () => {
      const parcelId = await makeParcel(handle.db, [])
      const [project] = await handle.db
        .insert(projects)
        .values({ parcelId, title: 'Elsewhere', createdBy: world.staff.userId })
        .returning({ id: projects.id })
      await deniedEarlier({ decidedOn: '2026-06-01', projectId: project?.id ?? '' })
    }
    expect(await warn(await ctx(setUp))).toBeNull()
  })

  it('says nothing for a denial 25 months earlier', async () =>
    expect(await warn(await ctx(() => deniedEarlier({ decidedOn: '2024-12-01' })))).toBeNull())

  it('dates a denial by operation of law from its legal effective date', async () =>
    expect(
      await warn(
        await ctx(() =>
          deniedEarlier({ decidedOn: '2026-06-01', transitionKey: 'recommendation_final' }),
        ),
      ),
    ).toBe(WARNING))

  it('counts the bar from the legal effective date, not the firing date', async () =>
    expect(
      await warn(
        await ctx(() =>
          deniedEarlier({
            decidedOn: '2024-12-20',
            firedOn: '2025-01-15',
            transitionKey: 'recommendation_final',
          }),
        ),
      ),
    ).toBeNull())

  it('says nothing once the denial was superseded by an adoption', async () =>
    expect(
      await warn(await ctx(() => deniedEarlier({ decidedOn: '2026-06-01', superseded: true }))),
    ).toBeNull())
})
