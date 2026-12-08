import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { clocks } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { localToUtc } from '@/features/inspections/zonedTime'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { moveProblemCopy } from '@/features/lifecycle/moveProblemCopy'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { activePack, setActivePackForTest } from '@/features/packs/registry'
import { townTimeZone } from '@/features/town/timeZone'
import { makeTestDb, type TestDb } from '@/test/db'
import { insertFixtureCase } from '@/test/lifecycleKindFixtures'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import {
  withTimedClocks,
  XX_CUTOFF,
  XX_HOURS,
  XX_MAILED,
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
      { case: ref, onDate: '2027-01-04' as CivilDate, expectedRowVersion: 1 },
      signal,
      at('2027-01-04'),
    ),
  )
  if (!opened.ok) throw new AppError(ErrorIds.DB_INVARIANT, `not opened: ${opened.error}`)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function move(key: string, entries: Record<string, string>) {
  return submitPanelForm(handle.db, staff, ref, key, entries, at(entries.acted_on ?? '2027-01-15'))
}

async function clockOf(ruleKey: string) {
  const [clock] = await handle.db
    .select()
    .from(clocks)
    .where(and(eq(clocks.caseId, ref.id), eq(clocks.ruleKey, ruleKey)))
  return clock
}

describe('clocks counted in hours, from a cutoff or after a delivery offset', () => {
  it('counts an hours clock from its start instant with no roll', async () => {
    const timed = { acted_on: '2027-01-15', filed_on: '2027-01-15', filed_at: '16:00' }
    expect(await move('start_hours', timed)).toMatchObject({ ok: true })
    const tz = await townTimeZone(handle.db, signal)
    expect(await clockOf(XX_HOURS)).toMatchObject({
      lengthUnit: 'hours',
      lengthValue: 48,
      startDate: '2027-01-15',
      startAt: localToUtc(d('2027-01-15'), 16 * 60, tz),
      dueAt: localToUtc(d('2027-01-17'), 16 * 60, tz),
      computedDue: '2027-01-17',
      currentDue: '2027-01-17',
      rolledFrom: null,
    })
  })

  it('refuses a malformed time', async () => {
    const timed = { acted_on: '2027-01-15', filed_on: '2027-01-15', filed_at: '4 pm' }
    expect(await move('start_hours', timed)).toEqual({
      ok: false,
      error: moveProblemCopy('time_malformed'),
    })
  })

  it('starts a window on a mailed notice after its offset', async () => {
    expect(await move('send_notice_by', { acted_on: '2027-02-01', sent_by: 'mail' })).toMatchObject(
      { ok: true },
    )
    expect(await clockOf(XX_MAILED)).toMatchObject({
      startDate: '2027-02-04',
      currentDue: '2027-03-08',
      rolledFrom: '2027-03-06',
      startAt: null,
      dueAt: null,
    })
  })

  it('counts a filing after the cutoff from the next open day', async () => {
    const late = { acted_on: '2027-01-15', filed_on: '2027-01-15', filed_at: '17:30' }
    expect(await move('file_at', late)).toMatchObject({ ok: true })
    expect(await clockOf(XX_CUTOFF)).toMatchObject({
      startDate: '2027-01-18',
      currentDue: '2027-02-17',
    })
  })
})
