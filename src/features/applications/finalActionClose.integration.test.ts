import { NH_CLASSIFICATIONS } from '@packs/nh/classifications'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks, projects, recordEvents } from '@/db/schema'
import { summarizeApplications } from '@/features/applications/recordSource'
import { isTransitionAllowed } from '@/features/applications/states'
import { transitionApplication } from '@/features/applications/transition'
import { recordLegislativeAction } from '@/features/mapAmendments/recordLegislativeAction'
import { setActivePackForTest } from '@/features/packs/registry'
import { loadLotConditions } from '@/features/parcels/lotConditions'
import { closeAppealPeriods } from '@/jobs/appealsDaily'
import { boardTypeBody } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import {
  applicationRow,
  at,
  completedMapAmendment,
  heldCommissionHearing,
  recommend,
  transmit,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: MapAmendmentWorld
let app: string

async function move(date: string) {
  const row = await applicationRow(handle.db, app)
  return await handle.db.transaction((tx) =>
    transitionApplication(
      tx,
      world.staff,
      {
        applicationId: app,
        to: 'closed',
        expectedRowVersion: row.rowVersion,
        onDate: d(date),
        closureReason: 'final_action',
      },
      signal,
      at(date),
    ),
  )
}

async function meetFollowUp() {
  await handle.db
    .update(clocks)
    .set({ status: 'met', metOn: '2027-06-01' })
    .where(and(eq(clocks.applicationId, app), eq(clocks.ruleKey, 'xx.final.probe')))
}

async function closeAppeals(date: string) {
  await handle.db.transaction((tx) => closeAppealPeriods(tx, d(date), signal))
}

async function courtWindowStatus() {
  const rows = await handle.db
    .select({ status: clocks.status })
    .from(clocks)
    .where(and(eq(clocks.applicationId, app), eq(clocks.ruleKey, 'xx.appeal.map_court')))
  return rows.map((r) => r.status)
}

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
  app = await completedMapAmendment(handle.db, world)
  const { hearingId } = await heldCommissionHearing(handle.db, world, app)
  await recommend(handle.db, world, app, hearingId)
  await transmit(handle.db, world, app)
  const acted = await recordLegislativeAction(
    handle.db,
    world.staff,
    {
      applicationId: app,
      votedOn: d('2027-05-20'),
      result: 'adopted',
      path: 'adopted_recommendation',
      conditions: [],
      findings: '',
      planFinding: 'agrees_with_plan',
      votesYes: 5,
      votesNo: 2,
      bodySize: 7,
    },
    signal,
    at('2027-05-21'),
  )
  if (!acted.ok) throw new Error(JSON.stringify(acted.error))
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('closing an adopted map amendment', () => {
  it('blocks closing an adopted amendment while the court window runs', async () => {
    await meetFollowUp()
    const r = await move('2027-06-01')
    expect(r.ok ? null : r.error).toMatchObject({
      gateBlocked: expect.arrayContaining([
        expect.objectContaining({
          outcome: {
            status: 'blocked',
            reason: 'Open deadlines remain: Court appeal of a map amendment.',
          },
        }),
      ]),
    })
  })

  it('keeps the court window open until the daily job lapses it', async () => {
    await meetFollowUp()
    const early = await move('2027-06-22')
    expect(early.ok ? null : early.error).toMatchObject({
      gateBlocked: expect.arrayContaining([
        expect.objectContaining({
          outcome: {
            status: 'blocked',
            reason: 'Open deadlines remain: Court appeal of a map amendment.',
          },
        }),
      ]),
    })
  })

  it('closes it once every deadline has run', async () => {
    await meetFollowUp()
    await closeAppeals('2027-06-22')
    expect((await move('2027-06-22')).ok).toBe(true)
    expect(await applicationRow(handle.db, app)).toMatchObject({
      state: 'closed',
      closureReason: 'final_action',
    })
    expect(await courtWindowStatus()).toEqual(['lapsed'])
    const expired = await handle.db
      .select({ occurredOn: recordEvents.occurredOn })
      .from(recordEvents)
      .where(
        and(eq(recordEvents.applicationId, app), eq(recordEvents.kind, 'appeal_period_expired')),
      )
    expect(expired).toEqual([{ occurredOn: '2027-06-22' }])
  })

  it('keeps the adopted outcome on the parcel after closing', async () => {
    await meetFollowUp()
    await closeAppeals('2027-06-22')
    expect((await move('2027-06-22')).ok).toBe(true)
    const row = await applicationRow(handle.db, app)
    const [project] = await handle.db
      .select({ parcelId: projects.parcelId })
      .from(projects)
      .where(eq(projects.id, row.projectId))
    const lot = await loadLotConditions(handle.db, project?.parcelId ?? '', signal)
    expect(lot.map((l) => ({ id: l.applicationId, decidedOn: l.decidedOn }))).toEqual([
      { id: app, decidedOn: '2027-05-20' },
    ])
    const [summary] = await summarizeApplications(handle.db, [app], { kind: 'public' }, signal)
    expect(summary?.status.label).toBe('Adopted')
  })

  it('keeps it open while a follow-up deadline is unmet', async () => {
    await closeAppeals('2027-06-22')
    const r = await move('2027-06-22')
    expect(r.ok ? null : r.error).toMatchObject({
      gateBlocked: expect.arrayContaining([
        expect.objectContaining({
          outcome: {
            status: 'blocked',
            reason: 'Open deadlines remain: Follow-up after an approving final action.',
          },
        }),
      ]),
    })
  })

  it('offers no close move to a decided NH site plan', () => {
    const nhSitePlan = boardTypeBody('nh.pb_site_plan', 'SPR', 'SPR')
    expect(NH_CLASSIFICATIONS.some((c) => c.key === 'nh.pb_site_plan')).toBe(true)
    expect(isTransitionAllowed('decided', 'closed', nhSitePlan.workflow)).toBe(false)
  })
})
