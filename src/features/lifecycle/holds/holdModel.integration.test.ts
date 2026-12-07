import { and, eq, sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Tx } from '@/db/client'
import { caseHolds, clocks, inspections } from '@/db/schema'
import type { ConfigPins } from '@/features/config/bindings'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { sweepLifecycleOutcomes } from '@/features/lifecycle/runner/sweep'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { lockClosuresExclusive } from '@/features/officeClosures/closureLock'
import { setActivePackForTest } from '@/features/packs/registry'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { hookSteps } from '@/test/hookCaseSteps'
import { openHookCase } from '@/test/hookWorld'
import { type LifecycleWorld, setupLifecycleWorld, sweep } from '@/test/lifecycleFixtures'
import { runWhileApplicationLocked } from '@/test/lockOrder'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import { XX_HM } from '@/test/packs/xx/holdKinds'
import {
  XX_HOLD_MODEL_PACK,
  XX_HOLD_MODEL_TYPE,
  XX_HOLD_MODEL_TYPE_KEY,
} from '@/test/packs/xx/holdModel'
import { submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'
import { activeHoldStatus } from './holdStatus'

const restored = vi.hoisted(() => ({ ids: [] as string[] }))

vi.mock('@/features/permitReview/nextPeriod', async (original) => ({
  ...(await original<typeof import('@/features/permitReview/nextPeriod')>()),
  restoreReviewPeriodOnReinstatement: (_tx: unknown, applicationId: string) => {
    restored.ids.push(applicationId)
    return Promise.resolve()
  },
}))

const at = (day: string) => new Date(`${day}T16:00:00Z`)
const ref = (id: string): CaseRef => ({ kind: 'application', id })

let handle: TestDb
let world: LifecycleWorld
let app: string

beforeEach(async () => {
  restored.ids = []
  handle = await makeTestDb()
  world = await setupLifecycleWorld(handle.db, XX_HOLD_MODEL_PACK)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    XX_HOLD_MODEL_TYPE_KEY,
    XX_HOLD_MODEL_TYPE,
  )
  app = (await openHookCase(handle.db, world, '2027-04-01', XX_HOLD_MODEL_TYPE_KEY)).id
  await moveOn('open_case', '2027-04-01')
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function moveOn(transitionKey: string, date: string) {
  return await submitPanelForm(
    handle.db,
    world.staff,
    ref(app),
    transitionKey,
    { acted_on: date },
    at(date),
  )
}

async function statusesOf(ruleKeys: string[]) {
  const rows = await clocksForCase(handle.db, ref(app))
  return ruleKeys.map((k) => rows.filter((c) => c.ruleKey === k).at(-1)?.status ?? null)
}

async function holdRows() {
  return await handle.db
    .select({
      holdKind: caseHolds.holdKind,
      releasedOn: caseHolds.releasedOn,
      releaseSource: caseHolds.releaseSource,
    })
    .from(caseHolds)
    .where(eq(caseHolds.caseId, app))
}

async function scheduleInspection(date: string) {
  const row = await hookSteps(handle.db, world).rowOf(ref(app))
  await handle.db.insert(inspections).values({
    applicationId: app,
    checklistVersionId: (row?.configPins as ConfigPins).applicationType,
    inspectionType: 'framing',
    channel: 'phone',
    contactName: 'Pat Contact',
    status: 'requested',
    bookingStatus: 'pending',
    preferredDate: date,
  })
}

async function inspectionStatuses() {
  const rows = await handle.db
    .select({ status: inspections.status, reason: inspections.cancelReason })
    .from(inspections)
    .where(eq(inspections.applicationId, app))
  return rows.map((r) => [r.status, r.reason])
}

async function caseRowIsFree(): Promise<boolean> {
  try {
    await handle.db.transaction((tx) =>
      tx.execute(sql`select id from applications where id = ${app} for update nowait`),
    )
    return true
  } catch {
    return false
  }
}

const sweepInOwnTransaction = (day: string) =>
  handle.db.transaction((tx) =>
    sweepLifecycleOutcomes(tx, day as CivilDate, new AbortController().signal, at(day)),
  )

const adjustmentsOf = (ruleKey: string) =>
  hookSteps(handle.db, world).adjustmentsOf(ref(app), ruleKey)

describe('the full hold model', () => {
  it('pauses every clock of the group and leaves the meeting clock running', async () => {
    await moveOn('deficiency_notice', '2027-04-11')
    expect(await statusesOf([XX_HM.overall, XX_HM.completeness, XX_HM.meeting])).toEqual([
      'stopped',
      'stopped',
      'running',
    ])
  })

  it('places the stay while no imminent peril is certified', async () =>
    expect(await moveOn('stay_pending_appeal', '2027-04-11')).toMatchObject({ ok: true }))

  it('refuses the stay once imminent peril is certified', async () => {
    await moveOn('certify_peril', '2027-04-10')
    expect(await moveOn('stay_pending_appeal', '2027-04-11')).toMatchObject({ ok: false })
    expect(await holdRows()).toEqual([])
  })

  it('releases on the applicant response, dated the response', async () => {
    await moveOn('mark_incomplete', '2027-04-11')
    await moveOn('receive_response', '2027-05-01')
    expect(await holdRows()).toEqual([
      expect.objectContaining({
        holdKind: XX_HM.incomplete,
        releasedOn: '2027-05-01',
        releaseSource: `event:${XX_HM.responseReceived}`,
      }),
    ])
  })

  it('releases when the limit clock elapses, dated the day after its due date', async () => {
    await moveOn('mark_incomplete', '2027-04-11')
    await sweep(handle.db, '2027-10-09')
    expect(await holdRows()).toEqual([
      expect.objectContaining({
        releasedOn: '2027-10-09',
        releaseSource: `clock:${XX_HM.incompleteLimit}`,
      }),
    ])
  })

  it('cancels open inspections on placement and restores the review period on release', async () => {
    await scheduleInspection('2027-04-20')
    await moveOn('pause_for_review', '2027-04-11')
    expect(await inspectionStatuses()).toEqual([['cancelled', 'permit_suspended']])
    expect(restored.ids).toEqual([])
    await moveOn('resume_review', '2027-04-21')
    expect(restored.ids).toEqual([app])
  })

  it('ends every hold when the case closes, without extending its clocks', async () => {
    await moveOn('pause_for_review', '2027-04-11')
    await moveOn('withdraw', '2027-04-21')
    expect(await holdRows()).toEqual([
      expect.objectContaining({ releasedOn: '2027-04-21', releaseSource: 'terminal' }),
    ])
    expect(await adjustmentsOf(XX_HM.overall)).toEqual([])
    expect(restored.ids).toEqual([])
  })

  it('shows the hold as the case status', async () => {
    await moveOn('pause_for_review', '2027-04-11')
    expect(await activeHoldStatus(handle.db, ref(app))).toEqual({
      label: 'Paused for review',
      portalLabel: 'Paused for review',
      suspends: false,
    })
  })

  it('waits for an office closure edit before the sweep locks a held case', async () => {
    await moveOn('mark_incomplete', '2027-04-11')
    const closure = await holdOpen(handle.db, (tx) => lockClosuresExclusive(tx))
    const running = sweepInOwnTransaction('2027-10-09')
    const waited = await blockedOrSettled(handle.db, running)
    const free = await caseRowIsFree()
    await closure.commit()
    await running
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
    expect(await holdRows()).toEqual([
      expect.objectContaining({ releaseSource: `clock:${XX_HM.incompleteLimit}` }),
    ])
  })

  it('locks the held case before the limit clock, and dates the release from the due date', async () => {
    await moveOn('mark_incomplete', '2027-04-11')
    const outcome = await runWhileApplicationLocked(
      handle.db,
      app,
      () => sweepInOwnTransaction('2027-10-20'),
      (tx: Tx) =>
        tx
          .select({ id: clocks.id })
          .from(clocks)
          .where(and(eq(clocks.caseId, app), eq(clocks.ruleKey, XX_HM.incompleteLimit)))
          .for('update', { skipLocked: true }),
    )
    expect(outcome).toMatchObject({ finishedWhileLocked: false, rowFreeToHolder: true })
    expect(await holdRows()).toEqual([expect.objectContaining({ releasedOn: '2027-10-09' })])
  })
})
