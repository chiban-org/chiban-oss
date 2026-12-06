import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { ErrorIds } from '@/constants/errorIds'
import { applications, clockAdjustments, clocks } from '@/db/schema'
import { stopExerciseClocks, tollStoppedClocks } from '@/features/appeals/suspensionClocks'
import {
  linkReliance,
  recordFinalApproval,
  recordRelianceResolution,
} from '@/features/boards/exercise'
import { adjustClock, recordAdjustment } from '@/features/clocks/adjustClock'
import { setActivePackForTest } from '@/features/packs/registry'
import { type BoardWorld, setupBoardWorld, submitBoardApplication } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_FIXED_CLOCK, XX_FIXED_CLOCK_KEY, XX_FIXED_CLOCK_RULE } from '@/test/packs/xx/fixedClock'
import { xxPackWith } from '@/test/packs/xx/variants'
import { categoryOfStateKey } from '@/test/stateKeyCategory'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const TODAY = d('2028-01-03')
let handle: TestDb
let world: BoardWorld

beforeAll(() => {
  setActivePackForTest(XX_FIXED_CLOCK)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, {
    pack: XX_FIXED_CLOCK,
    classificationKey: 'xx.board_variance',
  })
})
afterEach(async () => {
  setActivePackForTest(XX_FIXED_CLOCK)
  await handle.drop()
})

async function decidedVariance(): Promise<string> {
  const id = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-03-02')
  await handle.db
    .update(applications)
    .set({
      state: 'decided',
      stateCategory: 'decided',
      decidedOn: '2027-05-12',
    })
    .where(eq(applications.id, id))
  return id
}

async function fixedClockOf(applicationId: string) {
  const rows = await handle.db.select().from(clocks).where(eq(clocks.applicationId, applicationId))
  const clock = rows.find((c) => c.ruleKey === XX_FIXED_CLOCK_KEY && c.status !== 'superseded')
  if (clock === undefined) throw new Error('no fixed clock')
  return clock
}

async function withFixedClock() {
  const applicationId = await decidedVariance()
  const final = await handle.db.transaction((tx) =>
    recordFinalApproval(
      tx,
      world.staff,
      { applicationId, finalOn: d('2027-05-12') },
      signal,
      TODAY,
    ),
  )
  expect(final).toEqual({ ok: true, value: { dueOn: '2029-05-14' } })
  return { applicationId, clock: await fixedClockOf(applicationId) }
}

async function adjust(clockId: string, kind: 'extension' | 'waiver' | 'statutory_exception') {
  return await adjustClock(
    handle.db,
    world.admin,
    {
      clockId,
      kind,
      days: 5,
      reason: 'Needed',
      applicantConsent: true,
      legalAuthority: { citation: 'Vellmora Permit Act 1', explanation: 'Applies' },
    },
    signal,
  )
}

describe('a clock whose rule allows no adjustments', () => {
  it('refuses every staff adjustment on a clock whose rule allows none', async () => {
    const { clock } = await withFixedClock()
    for (const kind of ['extension', 'waiver', 'statutory_exception'] as const) {
      expect(await adjust(clock.id, kind)).toEqual({ ok: false, error: 'adjustment_not_allowed' })
    }
    expect(await handle.db.select().from(clockAdjustments)).toHaveLength(0)
  })

  it('keeps a clock running through a suspension when its rule allows no tolling', async () => {
    const { applicationId, clock } = await withFixedClock()
    await handle.db.transaction((tx) => stopExerciseClocks(tx, applicationId))
    await handle.db.transaction((tx) =>
      tollStoppedClocks(
        tx,
        world.staff,
        { applicationId, from: d('2027-06-01'), to: d('2027-07-01') },
        signal,
      ),
    )
    expect(await fixedClockOf(applicationId)).toMatchObject({
      status: 'running',
      currentDue: clock.currentDue,
    })
    expect(await handle.db.select().from(clockAdjustments)).toHaveLength(0)
  })

  it('still stops and tolls a clock whose rule declares no allowedAdjustments', async () => {
    const { allowedAdjustments: _none, ...unlimited } = XX_FIXED_CLOCK_RULE
    setActivePackForTest(
      xxPackWith({
        roles: { rules: { appealsExercise: XX_FIXED_CLOCK_KEY } },
        manifest: {
          rules: XX_FIXED_CLOCK.manifest.rules.map((r) =>
            r.key === XX_FIXED_CLOCK_KEY ? unlimited : r,
          ),
          classifications: XX_FIXED_CLOCK.manifest.classifications,
        },
      }),
    )
    const { applicationId, clock } = await withFixedClock()
    await handle.db.transaction((tx) => stopExerciseClocks(tx, applicationId))
    expect((await fixedClockOf(applicationId)).status).toBe('stopped')
    await handle.db.transaction((tx) =>
      tollStoppedClocks(
        tx,
        world.staff,
        { applicationId, from: d('2027-06-01'), to: d('2027-07-01') },
        signal,
      ),
    )
    const resumed = await fixedClockOf(applicationId)
    expect(resumed.status).toBe('running')
    expect(resumed.currentDue).not.toBe(clock.currentDue)
    expect(await handle.db.select().from(clockAdjustments)).toHaveLength(1)
  })

  it('throws when anything records a forbidden adjustment directly', async () => {
    const { clock } = await withFixedClock()
    await expect(
      handle.db.transaction((tx) =>
        recordAdjustment(
          tx,
          world.staff,
          clock,
          { kind: 'tolling', days: 3, newDue: d('2029-05-15'), reason: 'Suspended' },
          signal,
        ),
      ),
    ).rejects.toMatchObject({ id: ErrorIds.PACK_INVALID })
    await expect(
      handle.db.transaction((tx) =>
        recordAdjustment(
          tx,
          world.staff,
          clock,
          { kind: 'renewal', days: null, newDue: d('2030-05-15'), reason: 'Renewed' },
          signal,
        ),
      ),
    ).rejects.toMatchObject({ id: ErrorIds.PACK_INVALID })
    expect(await handle.db.select().from(clockAdjustments)).toHaveLength(0)
  })

  it('leaves the due date alone when the reliance floor may not adjust it', async () => {
    const { applicationId } = await withFixedClock()
    const planning = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-06-02')
    await linkReliance(
      handle.db,
      world.staff,
      { varianceApplicationId: applicationId, planningApplicationId: planning },
      signal,
    )
    const result = await recordRelianceResolution(
      handle.db,
      world.staff,
      {
        varianceApplicationId: applicationId,
        planningApplicationId: planning,
        resolvedOn: d('2029-02-01'),
      },
      signal,
    )
    expect(result).toEqual({ ok: true, value: { dueOn: '2029-05-14' } })
    expect((await fixedClockOf(applicationId)).currentDue).toBe('2029-05-14')
    expect(await handle.db.select().from(clockAdjustments)).toHaveLength(0)
  })
})
