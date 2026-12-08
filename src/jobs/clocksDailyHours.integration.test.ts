import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { clocks, notificationOutbox } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { localToUtc } from '@/features/inspections/zonedTime'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { activePack, setActivePackForTest } from '@/features/packs/registry'
import { townTimeZone } from '@/features/town/timeZone'
import { clocksDailyJob } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import { makeTestDb, type TestDb } from '@/test/db'
import { insertFixtureCase } from '@/test/lifecycleKindFixtures'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import {
  withTimedClocks,
  XX_CUTOFF,
  XX_HOURS,
  XX_TIMED_CASE,
} from '@/test/packs/xx/vocabulary/clockStarts'
import { submitPanelForm } from '@/test/panelForm'
import { staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const at = (day: string) => new Date(`${day}T22:00:00Z`)
const d = (s: string) => s as CivilDate

let handle: TestDb
let staff: Actor
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(XX_LIFECYCLE)
  ref = await insertFixtureCase(handle.db, XX_TIMED_CASE)
  setActivePackForTest(withTimedClocks(activePack()))
  staff = await staffActor(handle.db, 'staff')
  const opened = await handle.db.transaction((tx) =>
    openCase(
      tx,
      staff,
      { case: ref, onDate: d('2027-01-04'), expectedRowVersion: 1 },
      signal,
      at('2027-01-04'),
    ),
  )
  if (!opened.ok) throw new AppError(ErrorIds.DB_INVARIANT, `not opened: ${opened.error}`)
  const timed = { acted_on: '2027-01-15', filed_on: '2027-01-15', filed_at: '16:00' }
  expect(
    await submitPanelForm(handle.db, staff, ref, 'start_hours', timed, at('2027-01-15')),
  ).toMatchObject({ ok: true })
  const filed = { acted_on: '2027-01-15', filed_on: '2027-01-15', filed_at: '09:00' }
  expect(
    await submitPanelForm(handle.db, staff, ref, 'file_at', filed, at('2027-01-15')),
  ).toMatchObject({ ok: true })
})
afterEach(async () => {
  vi.useRealTimers()
  setActivePackForTest(null)
  await handle.drop()
})

async function statusOf(ruleKey: string) {
  const [clock] = await handle.db
    .select({ status: clocks.status, currentDue: clocks.currentDue })
    .from(clocks)
    .where(and(eq(clocks.caseId, ref.id), eq(clocks.ruleKey, ruleKey)))
  return clock
}

async function queuedEvents() {
  const rows = await handle.db
    .select({ event: notificationOutbox.event })
    .from(notificationOutbox)
    .where(eq(notificationOutbox.caseId, ref.id))
  return rows.map((r) => r.event)
}

async function runDailyAt(day: string, minute: number) {
  const tz = await townTimeZone(handle.db, signal)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(localToUtc(d(day), minute, tz))
  const result = await runJob(handle.db, clocksDailyJob, { today: d(day) }, signal)
  vi.useRealTimers()
  return result
}

describe('the daily job on the due date of an hours clock', () => {
  it('leaves the clock running before its due instant', async () => {
    await runDailyAt('2027-01-17', 15 * 60)
    expect(await statusOf(XX_HOURS)).toEqual({ status: 'running', currentDue: '2027-01-17' })
    expect(await queuedEvents()).toContain('case_clock_due_soon')
  })

  it('marks the clock overdue once its due instant has passed', async () => {
    await runDailyAt('2027-01-17', 17 * 60)
    expect(await queuedEvents()).not.toContain('case_clock_due_soon')
    expect(await statusOf(XX_HOURS)).toEqual({ status: 'overdue', currentDue: '2027-01-17' })
  })

  it('leaves a clock counted in days running on its due date', async () => {
    const due = (await statusOf(XX_CUTOFF))?.currentDue ?? ''
    await runDailyAt(due, 23 * 60)
    expect(await statusOf(XX_CUTOFF)).toEqual({ status: 'running', currentDue: due })
  })
})
