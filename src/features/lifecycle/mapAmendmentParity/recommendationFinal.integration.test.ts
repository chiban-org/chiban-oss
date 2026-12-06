import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { noticeStatusText } from '@/app/(staff)/staff/applications/[applicationId]/decisionNoticePanel'
import { abutterLists } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { loadDecisionNotice } from '@/features/applications/decisionNoticeView'
import { firedMoveOf } from '@/features/lifecycle/readers/outcomeMoves'
import { setActivePackForTest } from '@/features/packs/registry'
import { BOARD_FEES } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  type MapAmendmentWorld,
  setupMapAmendmentWorld,
  stateOf,
} from '@/test/mapAmendmentFixtures'
import { forward } from '@/test/mapAmendmentMoves'
import { auditActions } from '@/test/mapAmendmentReads'
import {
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
import { portalLabelOf } from '@/test/portalLabelFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const C1 = { code: 'C1', text: 'Buffer the north line.', precedent: false }
let handle: TestDb
let world: MapAmendmentWorld

async function recommended(result: 'approve_with_conditions' | 'disapprove' | 'approve') {
  const app = await completedMapAmendment(handle.db, world)
  const { hearingId } = await heldCommissionHearing(handle.db, world, app)
  await recommend(handle.db, world, app, hearingId, {
    result,
    conditions: result === 'approve_with_conditions' ? [C1] : [],
  })
  return app
}

const firedOf = (id: string) => firedMoveOf(handle.db, { kind: 'application', id })

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('firing recommendation_final on the runner', () => {
  it('fires each recommendation outcome the day after the 90th day, dated the 90th day', async () => {
    const approved = await recommended('approve')
    const withConditions = await recommended('approve_with_conditions')
    const disapproved = await recommended('disapprove')
    expect(await runDaily(handle.db, '2027-06-09')).toMatchObject({ failures: [] })
    expect(await stateOf(handle.db, approved)).toMatchObject({
      state: 'final_by_law',
      stateCategory: 'decided',
      substep: null,
    })
    expect(await stateOf(handle.db, withConditions)).toMatchObject({ state: 'final_by_law' })
    expect(await stateOf(handle.db, disapproved)).toMatchObject({
      state: 'denied_by_law',
      stateCategory: 'closed_denied',
    })
    expect(await firedOf(withConditions)).toMatchObject({
      transitionKey: 'recommendation_final',
      dueOn: '2027-06-08',
      firedOn: '2027-06-09',
      effectiveOn: '2027-06-08',
    })
    expect(await nodesOf(handle.db, withConditions)).toEqual([
      {
        kind: 'legislative_decision',
        occurredOn: '2027-06-08',
        outcome: 'approved_with_conditions',
      },
    ])
    expect(await nodesOf(handle.db, disapproved)).toEqual([
      { kind: 'legislative_decision', occurredOn: '2027-06-08', outcome: 'denied' },
    ])
    expect(await clockRows(handle.db, withConditions, 'xx.appeal.map_court')).toMatchObject([
      { startDate: '2027-06-08', currentDue: '2027-07-08' },
    ])
    expect(await auditActions(handle.db, withConditions)).toContain('application.transition')
  })

  it('records the decided date as the fired date', async () => {
    const app = await recommended('approve')
    await runDaily(handle.db, '2027-06-09')
    expect(await stateOf(handle.db, app)).toMatchObject({ state: 'final_by_law' })
    expect((await firedOf(app))?.firedOn).toBe('2027-06-09')
  })

  it('fires nothing on a forwarded case and leaves the clock overdue', async () => {
    const app = await completedMapAmendment(handle.db, world)
    expect((await forward(handle.db, world, app, '2027-03-15', at('2027-03-16'))).ok).toBe(true)
    expect(await runDaily(handle.db, '2027-06-17')).toMatchObject({
      fired: [],
      failures: [],
      noOutcome: [`application:${app}`],
    })
    expect(await clockStatus(handle.db, app, 'xx.ma.legislative')).toMatchObject({
      status: 'overdue',
    })
    expect(await firedOf(app)).toBeNull()
  })

  it('fires an approval past a fee failure', async () => {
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
    const app = await recommended('approve')
    await handle.db
      .update(abutterLists)
      .set({ status: 'superseded', supersededBy: randomUUID() })
      .where(eq(abutterLists.applicationId, app))
    expect(await runDaily(handle.db, '2027-06-09')).toMatchObject({
      fired: [`application:${app}`],
      feesDeferred: [`application:${app}`],
      failures: [],
    })
    expect(await stateOf(handle.db, app)).toMatchObject({ state: 'final_by_law' })
    expect(await auditActions(handle.db, app)).toContain('fees.assessment_deferred')
  })

  it('starts the restriction certificate only when conditions impose a restriction', async () => {
    const approved = await recommended('approve')
    const withConditions = await recommended('approve_with_conditions')
    await runDaily(handle.db, '2027-06-09')
    expect(await clockRows(handle.db, withConditions, 'xx.ma.certificate')).toMatchObject([
      { startDate: '2027-06-08', currentDue: '2027-07-08' },
    ])
    expect(await clockRows(handle.db, approved, 'xx.ma.certificate')).toEqual([])
  })

  it('keeps the legal, fired and recorded dates apart when the sweep runs late', async () => {
    const app = await recommended('approve_with_conditions')
    await runDaily(handle.db, '2027-06-20')
    expect(await firedOf(app)).toMatchObject({
      dueOn: '2027-06-08',
      firedOn: '2027-06-09',
      effectiveOn: '2027-06-08',
    })
    expect(await clockRows(handle.db, app, 'xx.appeal.map_court')).toMatchObject([
      { startDate: '2027-06-08', currentDue: '2027-07-08' },
    ])
  })

  it('labels the portal and the notice panel', async () => {
    const app = await recommended('approve_with_conditions')
    await runDaily(handle.db, '2027-06-09')
    expect(await portalLabelOf(handle.db, app)).toBe('Became final by operation of law')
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
