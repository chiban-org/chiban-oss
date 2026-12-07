import { and, eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { clocks, notificationOutbox } from '@/db/schema'
import { recordFinalWrittenApproval } from '@/features/decisions/recording'
import { setActivePackForTest } from '@/features/packs/registry'
import { clocksDailyJob, markOverdue, markUnrecordedVoid } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import { type BoardWorld, setupBoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { decideUnderXx, HEARING_DATE } from '@/test/deliveryFixtures'
import { XX_RECORDING, XX_VOID_KEY } from '@/test/packs/xx/variants'
import { addDays, type CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const APPROVED = '2027-04-20' as CivilDate
const DUE = addDays(APPROVED, 90)
const NOW = new Date('2027-09-30T16:00:00Z')
let handle: TestDb
let world: BoardWorld

beforeAll(() => {
  setActivePackForTest(XX_RECORDING)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, {
    zbaMeetings: [HEARING_DATE],
    pack: XX_RECORDING,
    classificationKey: 'xx.board_variance',
  })
})
afterEach(async () => {
  await handle.drop()
})

async function approvedVariance(): Promise<string> {
  const made = await decideUnderXx(handle.db, world)
  const approved = await recordFinalWrittenApproval(
    handle.db,
    world.staff,
    { decisionId: made.decisionId, approvedOn: APPROVED },
    signal,
    NOW,
  )
  expect(approved.ok).toBe(true)
  return made.applicationId
}

async function recordingClockStatus(applicationId: string) {
  const [row] = await handle.db
    .select({ status: clocks.status })
    .from(clocks)
    .where(and(eq(clocks.applicationId, applicationId), eq(clocks.ruleKey, XX_VOID_KEY)))
  return row?.status
}

const overdueNotices = async (applicationId: string) =>
  await handle.db
    .select({ id: notificationOutbox.id })
    .from(notificationOutbox)
    .where(
      and(
        eq(notificationOutbox.applicationId, applicationId),
        eq(notificationOutbox.event, 'clock_overdue'),
      ),
    )

describe('the daily job and an unrecorded variance past its recording deadline', () => {
  it('voids the recording clock without sending an overdue notice for it', async () => {
    const applicationId = await approvedVariance()
    const ran = await runJob(handle.db, clocksDailyJob, { today: addDays(DUE, 1) }, signal)
    expect(ran).toEqual({ ok: true, value: undefined })
    const [voidClock] = await handle.db
      .select({ status: clocks.status })
      .from(clocks)
      .where(and(eq(clocks.applicationId, applicationId), eq(clocks.ruleKey, XX_VOID_KEY)))
    expect(voidClock?.status).toBe('lapsed')
    const overdue = await handle.db
      .select({ payload: notificationOutbox.payload })
      .from(notificationOutbox)
      .where(
        and(
          eq(notificationOutbox.applicationId, applicationId),
          eq(notificationOutbox.event, 'clock_overdue'),
        ),
      )
    expect(overdue).toEqual([])
  })

  it('leaves a recording clock committed after the void pass to the void pass, unmarked and unnoticed', async () => {
    const today = addDays(DUE, 1)
    const failures: string[] = []
    expect(await markUnrecordedVoid(handle.db, today, signal, failures)).toEqual({ voided: [] })
    const applicationId = await approvedVariance()
    await markOverdue(handle.db, today, failures, signal)
    expect(failures).toEqual([])
    expect(await recordingClockStatus(applicationId)).toBe('running')
    expect(await overdueNotices(applicationId)).toEqual([])
    expect(await markUnrecordedVoid(handle.db, today, signal, failures)).toEqual({
      voided: [applicationId],
    })
    expect(await recordingClockStatus(applicationId)).toBe('lapsed')
  })
})
