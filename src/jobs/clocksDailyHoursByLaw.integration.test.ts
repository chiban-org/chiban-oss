import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { caseTransitions, clocks } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { localToUtc } from '@/features/inspections/zonedTime'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { activePack, setActivePackForTest } from '@/features/packs/registry'
import type { Lifecycle, StatePack } from '@/features/packs/schema'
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

const ELAPSING: Lifecycle = {
  ...XX_TIMED_CASE,
  transitions: [
    ...XX_TIMED_CASE.transitions,
    {
      key: 'elapse',
      label: 'Elapse',
      from: 'in_force',
      to: 'ended',
      action: { type: 'staff_action' },
      actors: ['operation_of_law'],
      operationOfLaw: { clock: XX_HOURS, trigger: 'on_elapse', effectiveOn: 'fired_on' },
      citation: { label: 'Vellmora Calendar Act 8', url: 'https://laws.example/vellmora/calendar' },
    },
  ],
}

function byLaw(pack: StatePack): StatePack {
  return {
    ...pack,
    manifest: {
      ...pack.manifest,
      rules: pack.manifest.rules.map((r) =>
        r.key === XX_HOURS && r.kind === 'clock'
          ? { ...r, consequence: { kind: 'lifecycle_outcome', text: 'It ends by law.' } }
          : r,
      ),
    },
  }
}

let handle: TestDb
let staff: Actor
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(XX_LIFECYCLE)
  ref = await insertFixtureCase(handle.db, ELAPSING)
  setActivePackForTest(byLaw(withTimedClocks(activePack())))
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

async function runDailyAt(day: string, minute: number) {
  const tz = await townTimeZone(handle.db, signal)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(localToUtc(d(day), minute, tz))
  const result = await runJob(handle.db, clocksDailyJob, { today: d(day) }, signal)
  vi.useRealTimers()
  return result
}

async function elapseMove() {
  const [row] = await handle.db
    .select({ effectiveOn: caseTransitions.effectiveOn, payload: caseTransitions.payload })
    .from(caseTransitions)
    .where(and(eq(caseTransitions.caseId, ref.id), eq(caseTransitions.transitionKey, 'elapse')))
  return row
}

describe('an hours clock that ends the case by law', () => {
  it('moves the case on the due date once the due instant has passed', async () => {
    await runDailyAt('2027-01-17', 17 * 60)
    const [clock] = await handle.db
      .select({ status: clocks.status })
      .from(clocks)
      .where(and(eq(clocks.caseId, ref.id), eq(clocks.ruleKey, XX_HOURS)))
    expect({ clock: clock?.status, state: (await loadCaseRow(handle.db, ref))?.state }).toEqual({
      clock: 'lapsed',
      state: 'ended',
    })
    expect(await elapseMove()).toMatchObject({
      effectiveOn: '2027-01-17',
      payload: { due_on: '2027-01-17', fired_on: '2027-01-17' },
    })
  })

  it('leaves the case before the due instant', async () => {
    await runDailyAt('2027-01-17', 15 * 60)
    expect((await loadCaseRow(handle.db, ref))?.state).toBe('in_force')
  })

  it('dates a later firing on the civil date of the due instant', async () => {
    await runDailyAt('2027-01-18', 9 * 60)
    expect((await loadCaseRow(handle.db, ref))?.state).toBe('ended')
    expect(await elapseMove()).toMatchObject({ effectiveOn: '2027-01-17' })
  })
})
