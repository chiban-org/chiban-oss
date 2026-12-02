import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { noticeStatusText } from '@/app/(staff)/staff/applications/[applicationId]/decisionNoticePanel'
import { auditLog, mapAmendmentRecommendations } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { loadDecisionNotice } from '@/features/applications/decisionNoticeView'
import { liveFiredOutcome } from '@/features/applications/firedOutcomes'
import { fireAutomaticOutcomes } from '@/features/applications/operationOfLaw'
import { startClocksFor } from '@/features/clocks/startClocks'
import { recordForwardWithoutRecommendation } from '@/features/mapAmendments/recordRecommendation'
import { setActivePackForTest } from '@/features/packs/registry'
import { portalStateLabel } from '@/features/portal/portalStateLabel'
import { makeApplication } from '@/test/applicationFixtures'
import { BOARD_FEES } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import {
  applicationRow,
  at,
  clockRows,
  clockStatus,
  completedMapAmendment,
  heldCommissionHearing,
  nodesOf,
  recommend,
  runDaily,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { XX_MA_TYPE_KEY } from '@/test/packs/xx/mapAmendmentRules'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const C1 = { code: 'C1', text: 'Buffer the north line.', precedent: false }
let handle: TestDb
let world: MapAmendmentWorld

async function recommended(result: 'approve_with_conditions' | 'disapprove'): Promise<string> {
  const app = await completedMapAmendment(handle.db, world)
  const { hearingId } = await heldCommissionHearing(handle.db, world, app)
  await recommend(handle.db, world, app, hearingId, {
    result,
    conditions: result === 'disapprove' ? [] : [C1],
  })
  return app
}

async function auditActions(applicationId: string): Promise<string[]> {
  const rows = await handle.db
    .select({ action: auditLog.action })
    .from(auditLog)
    .where(eq(auditLog.entityId, applicationId))
  return rows.map((r) => r.action)
}

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('firing recommendation_final', () => {
  it('fires an approval the day after the 90th day and dates it the 90th day', async () => {
    const app = await recommended('approve_with_conditions')
    expect(await runDaily(handle.db, '2027-06-09')).toMatchObject({ fired: [app], failures: [] })
    expect(await applicationRow(handle.db, app)).toMatchObject({ state: 'decided' })
    expect(await liveFiredOutcome(handle.db, app)).toMatchObject({
      result: 'recommendation_final',
      dueOn: '2027-06-08',
      firedOn: '2027-06-09',
      legalEffectiveOn: '2027-06-08',
    })
    expect(await nodesOf(handle.db, app)).toEqual([
      {
        kind: 'legislative_decision',
        occurredOn: '2027-06-08',
        outcome: 'approved_with_conditions',
      },
    ])
    expect(await clockRows(handle.db, app, 'xx.appeal.map_court')).toMatchObject([
      { startDate: '2027-06-08', currentDue: '2027-07-08' },
    ])
    expect(await auditActions(app)).toContain('application.recommendation_final')
  })

  it('fires a disapproval to denied', async () => {
    const app = await recommended('disapprove')
    await runDaily(handle.db, '2027-06-09')
    expect(await applicationRow(handle.db, app)).toMatchObject({ state: 'denied' })
    expect(await nodesOf(handle.db, app)).toEqual([
      { kind: 'legislative_decision', occurredOn: '2027-06-08', outcome: 'denied' },
    ])
  })

  it('fires nothing on a case forwarded without a recommendation and lists it', async () => {
    const app = await completedMapAmendment(handle.db, world)
    const forwarded = await recordForwardWithoutRecommendation(
      handle.db,
      world.staff,
      { applicationId: app },
      signal,
      at('2027-03-16'),
    )
    expect(forwarded.ok).toBe(true)
    expect(await runDaily(handle.db, '2027-06-17')).toMatchObject({
      fired: [],
      failures: [],
      noOutcome: [app],
    })
    expect(await clockStatus(handle.db, app, 'xx.ma.legislative')).toMatchObject({
      status: 'overdue',
    })
    expect(await liveFiredOutcome(handle.db, app)).toBeNull()
  })

  it('fires an approval past a fee failure and lists it', async () => {
    await saveAndPublish(handle.db, world.admin, 'fee_schedule', 'board-fees', {
      ...BOARD_FEES,
      lines: [
        ...BOARD_FEES.lines,
        {
          code: 'approval_notice',
          label: 'Notice of the outcome',
          due: 'at_approval',
          expr: {
            op: 'per_unit',
            source: { kind: 'count_of', what: 'abutters_on_issued_list' },
            centsPerUnit: 100,
          },
        },
      ],
    })
    const made = await makeApplication(
      handle.db,
      world,
      { state: 'under_review', receivedDate: '2027-01-04', completedDate: '2027-01-14' },
      at('2027-01-04'),
      XX_MA_TYPE_KEY,
    )
    const app = made.applicationId
    await handle.db.insert(mapAmendmentRecommendations).values({
      applicationId: app,
      result: 'approve',
      votedOn: '2027-03-10',
      recordedBy: world.staff.userId,
    })
    await handle.db.transaction((tx) =>
      startClocksFor(tx, app, 'recommendation_made', d('2027-03-10'), signal),
    )
    expect(await runDaily(handle.db, '2027-06-09')).toMatchObject({
      fired: [app],
      feesDeferred: [app],
      failures: [],
    })
    expect(await applicationRow(handle.db, app)).toMatchObject({ state: 'decided' })
    expect(await auditActions(app)).toContain('fees.assessment_deferred')
  })

  it('labels the portal and the notice panel', async () => {
    const app = await recommended('approve_with_conditions')
    await runDaily(handle.db, '2027-06-09')
    expect(await portalStateLabel(handle.db, app, 'decided')).toBe(
      'Became final by operation of law',
    )
    const context = await loadApplicationContext(handle.db, app, signal)
    if (context === null) throw new Error('no application')
    const notice = await loadDecisionNotice(handle.db, context)
    expect(notice).toMatchObject({ finalOn: '2027-06-08', refusedOn: null })
    if (notice === null) throw new Error('no notice view')
    expect(noticeStatusText(notice, 'decided', d('2027-06-10'))).toBe(
      'Became final by operation of law on June 8, 2027 (Vellmora Permit Act 40).',
    )
  })
})
