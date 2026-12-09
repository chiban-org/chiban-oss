import { KY_PACK } from '@packs/ky'
import { KY_MAP_AMENDMENT_PLAN } from '@packs/ky/scenarios/mapAmendmentCases'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { feeAssessments } from '@/db/schema'
import { firedMoveOf } from '@/features/lifecycle/readers/outcomeMoves'
import { setActivePackForTest } from '@/features/packs/registry'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { setupKyFollowUps } from '@/test/kyFollowUpFixtures'
import { stateOf } from '@/test/mapAmendmentFixtures'
import { packStarter } from '@/test/packData'
import { useSuiteClock } from '@/test/packSuite/clock'
import {
  commissionMeeting,
  councilAdopts,
  recommendedCase,
  runDaily,
  transmitted,
} from '@/test/packSuite/mapAmendments'
import { type SuiteWorld, submitScenario } from '@/test/packSuite/world'
import type { CivilDate } from '@/types/civilDate'

const d = (s: string) => s as CivilDate
const PLAN = KY_MAP_AMENDMENT_PLAN
let handle: TestDb
let world: SuiteWorld

useSuiteClock()
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupKyFollowUps(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function recommendedOnMonday(): Promise<string> {
  const meetingId = await commissionMeeting(handle.db, world, PLAN.hearingOn)
  return await recommendedCase(handle.db, world, PLAN, meetingId)
}

describe('Kentucky map amendments on a rolled Sunday deadline', () => {
  it('fires recommendation_final on Tuesday dated the unrolled Sunday', async () => {
    const app = await recommendedOnMonday()
    await runDaily(handle.db, d('2027-06-15'))
    expect(await firedMoveOf(handle.db, { kind: 'application', id: app })).toMatchObject({
      transitionKey: 'recommendation_final',
      dueOn: '2027-06-14',
      firedOn: '2027-06-15',
      effectiveOn: '2027-06-13',
    })
  })

  it('anchors the Circuit Court window on the legal date, not the recording time, even when the job runs late', async () => {
    const app = await recommendedOnMonday()
    await runDaily(handle.db, d('2027-06-18'))
    const court = (await handle.db.query.clocks.findMany()).filter(
      (c) => c.caseKind === 'application' && c.caseId === app && c.ruleKey === 'ky.appeal.court',
    )
    expect(court.map((c) => ({ startDate: c.startDate, currentDue: c.currentDue }))).toEqual([
      { startDate: '2027-06-13', currentDue: '2027-07-13' },
    ])
  })

  it('accepts a council vote on the rolled Monday', async () => {
    const app = await recommendedOnMonday()
    await transmitted(handle.db, world, PLAN, app)
    await councilAdopts(handle.db, world, PLAN, app, d('2027-06-14'))
    expect(await stateOf(handle.db, app)).toMatchObject({ state: 'adopted' })
  })

  it('assesses the intake fees when a priced map amendment is submitted', async () => {
    const schedule = packStarter(KY_PACK, 'MA').feeSchedule
    await saveAndPublish(handle.db, world.admin, 'fee_schedule', schedule.key, {
      ...schedule,
      lines: schedule.lines.map((line) =>
        line.code === 'application' ? { ...line, expr: { op: 'flat', cents: 7500 } } : line,
      ),
    })
    const id = await submitScenario(handle.db, world, PLAN)
    const rows = await handle.db
      .select({ stage: feeAssessments.stage })
      .from(feeAssessments)
      .where(eq(feeAssessments.applicationId, id))
    expect(rows.map((r) => r.stage)).toEqual(['at_intake'])
  })
})
