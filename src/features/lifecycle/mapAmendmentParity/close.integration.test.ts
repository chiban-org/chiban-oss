import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks } from '@/db/schema'
import { summarizeApplications } from '@/features/applications/recordSource'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { blockedMoves } from '@/features/lifecycle/blockedMoves'
import {
  latestBodyOutcomes,
  operativeDecisionMove,
} from '@/features/lifecycle/readers/outcomeMoves'
import { setActivePackForTest } from '@/features/packs/registry'
import { loadLotConditions } from '@/features/parcels/lotConditions'
import { closeAppealPeriods } from '@/jobs/appealsDaily'
import { makeTestDb, type TestDb } from '@/test/db'
import { filePetition, firedNodeId } from '@/test/mapAmendmentFired'
import {
  decisionRowOf,
  type MapAmendmentWorld,
  setupMapAmendmentWorld,
  stateOf,
} from '@/test/mapAmendmentFixtures'
import { adopt, moveCase } from '@/test/mapAmendmentMoves'
import {
  applicationRow,
  at,
  completedMapAmendment,
  heldCommissionHearing,
  recommend,
  runDaily,
  transmit,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: MapAmendmentWorld
let app: string

const ref = () => ({ kind: 'application', id: app }) as const
const closeOn = (date: string) =>
  moveCase(
    handle.db,
    world.staff,
    { applicationId: app, transitionKey: 'close', effectiveOn: d(date), payload: {} },
    at(date),
  )
const closeReasons = async (now: string) =>
  (await blockedMoves(handle.db, ref(), world.staff, signal, at(now))).find(
    (m) => m.transitionKey === 'close',
  )?.reasons
const errorOf = (result: { ok: true } | { ok: false; error: unknown }) =>
  result.ok ? null : result.error

const closeAppeals = (today: string) =>
  handle.db.transaction((tx) => closeAppealPeriods(tx, d(today), signal))

async function meetFollowUp() {
  await handle.db
    .update(clocks)
    .set({ status: 'met', metOn: '2027-06-01' })
    .where(and(clocksOfApplication(app), eq(clocks.ruleKey, 'xx.final.probe')))
}

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
  app = await completedMapAmendment(handle.db, world)
  const { hearingId } = await heldCommissionHearing(handle.db, world, app)
  await recommend(handle.db, world, app, hearingId)
  await transmit(handle.db, world, app)
  const acted = await adopt(handle.db, world, app, { votedOn: '2027-05-20', now: at('2027-05-21') })
  if (!acted.ok) throw new Error(`adopt: ${acted.error}`)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('closing an adopted map amendment on the runner', () => {
  it('blocks closing an adopted amendment while the court window runs', async () => {
    await meetFollowUp()
    expect(await closeReasons('2027-06-01')).toEqual([
      expect.stringMatching(/^Open deadlines remain: .*Court appeal of a map amendment.*\.$/),
    ])
  })

  it('keeps the court window open until the daily job lapses it', async () => {
    await meetFollowUp()
    await runDaily(handle.db, '2027-06-21')
    await closeAppeals('2027-06-21')
    expect(errorOf(await closeOn('2027-06-21'))).toBe('condition_unmet')
  })

  it('closes it once every deadline has run', async () => {
    await meetFollowUp()
    await runDaily(handle.db, '2027-06-22')
    await closeAppeals('2027-06-22')
    expect((await closeOn('2027-06-22')).ok).toBe(true)
    expect(await stateOf(handle.db, app)).toMatchObject({ state: 'closed' })
    expect(await applicationRow(handle.db, app)).toMatchObject({ closureReason: 'staff_closes' })
    const court = await handle.db
      .select({ status: clocks.status })
      .from(clocks)
      .where(and(clocksOfApplication(app), eq(clocks.ruleKey, 'xx.appeal.map_court')))
    expect(court.map((c) => c.status)).toEqual(['lapsed'])
  })

  it('keeps the adopted outcome on the parcel after closing', async () => {
    await meetFollowUp()
    await runDaily(handle.db, '2027-06-22')
    await closeAppeals('2027-06-22')
    expect((await closeOn('2027-06-22')).ok).toBe(true)
    const decision = await operativeDecisionMove(handle.db, ref())
    expect(decision).toMatchObject({ outcome: 'approved', effectiveOn: '2027-05-20' })
    expect(await decisionRowOf(handle.db, app)).toMatchObject({ closureReason: 'staff_closes' })
    expect((await latestBodyOutcomes(handle.db, [app])).get(app)).toMatchObject({
      outcome: 'approved',
      votedOn: '2027-05-20',
      label: 'Adopted',
    })
    const [summary] = await summarizeApplications(handle.db, [app], { kind: 'public' }, signal)
    expect(summary?.status.label).toBe('Adopted')
    const lot = await loadLotConditions(handle.db, world.parcelId, signal)
    expect(lot.map((entry) => entry.applicationId)).toContain(app)
  })

  it('keeps it open while a follow-up deadline is unmet', async () => {
    await runDaily(handle.db, '2027-06-22')
    await closeAppeals('2027-06-22')
    expect(errorOf(await closeOn('2027-06-22'))).toBe('condition_unmet')
    expect(await closeReasons('2027-06-22')).toEqual([
      'Open deadlines remain: Follow-up after an approving final action.',
    ])
  })

  it('keeps the amendment open while the court petition is pending', async () => {
    await meetFollowUp()
    const filed = await filePetition(
      handle.db,
      world,
      await firedNodeId(handle.db, app),
      '2027-06-10',
      at('2027-06-10'),
    )
    expect(filed.ok).toBe(true)
    await runDaily(handle.db, '2027-06-22')
    expect(await closeReasons('2027-06-22')).toContain(
      "A court petition is pending. Record the court's ruling first.",
    )
  })
})
