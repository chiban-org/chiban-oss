import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { clocks, officeClosures } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { localToUtc } from '@/features/inspections/zonedTime'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { moveProblemCopy } from '@/features/lifecycle/moveProblemCopy'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { moveOpenClocks } from '@/features/officeClosures/moveOpenClocks'
import { activePack, setActivePackForTest } from '@/features/packs/registry'
import { townTimeZone } from '@/features/town/timeZone'
import { makeTestDb, type TestDb } from '@/test/db'
import { insertFixtureCase } from '@/test/lifecycleKindFixtures'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import {
  agreementLifecycle,
  HOURS_CLOCK,
  recordOnly,
  withClockStartRules,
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
const SYSTEM = { kind: 'system', job: 'office-closure' } as const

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

async function closeOffice(day: string): Promise<string[]> {
  const before = await loadTownCalendar(handle.db, signal)
  await handle.db.insert(officeClosures).values({
    kind: 'one_off',
    closedOn: day,
    reason: 'Storm',
    addedOn: '2027-01-15',
    addedBy: staff.userId,
  })
  return await handle.db.transaction(async (tx) => {
    const after = await loadTownCalendar(tx, signal)
    return await moveOpenClocks(tx, SYSTEM, { before, after }, d(day), signal, d(day))
  })
}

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
    const panel = await loadCasePanel(handle.db, ref, staff, signal, at('2027-01-15'))
    expect(panel?.clocks).toContainEqual(
      expect.objectContaining({ label: 'Emergency order review', due: '2027-01-17' }),
    )
  })

  it('leaves an hours clock where it is when the office closes on its due day', async () => {
    const timed = { acted_on: '2027-01-20', filed_on: '2027-01-20', filed_at: '16:00' }
    await move('start_hours', timed)
    expect(await clockOf(XX_HOURS)).toMatchObject({ currentDue: '2027-01-22' })
    expect(await closeOffice('2027-01-22')).toEqual([])
    expect(await clockOf(XX_HOURS)).toMatchObject({ currentDue: '2027-01-22' })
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

  it('does not ask for a time on a move whose lifecycle does not bind the hours clock', async () => {
    const other = agreementLifecycle(
      'xx.untimed_case',
      [
        recordOnly('start_untimed', 'Start without a time', [], {
          emits: [HOURS_CLOCK.startEvent],
        }),
      ],
      [XX_MAILED],
    )
    setActivePackForTest(XX_LIFECYCLE)
    const otherRef = await insertFixtureCase(handle.db, other)
    setActivePackForTest(withClockStartRules(withTimedClocks(activePack()), [], [], XX_TIMED_CASE))
    const opened = await handle.db.transaction((tx) =>
      openCase(
        tx,
        staff,
        { case: otherRef, onDate: d('2027-01-04'), expectedRowVersion: 1 },
        signal,
        at('2027-01-04'),
      ),
    )
    expect(opened).toMatchObject({ ok: true })
    const entries = { acted_on: '2027-01-15' }
    expect(
      await submitPanelForm(handle.db, staff, otherRef, 'start_untimed', entries, at('2027-01-15')),
    ).toEqual({ ok: true, message: expect.any(String) })
  })

  it('puts an hourly notice lead the declared hours before the hearing instant', async () => {
    const lead = { ...HOURS_CLOCK, clockType: 'notice_lead', direction: 'before' } as const
    const pack = activePack()
    const rules = pack.manifest.rules.map((r) => (r.key === XX_HOURS ? lead : r))
    setActivePackForTest({ ...pack, manifest: { ...pack.manifest, rules } })
    const hearing = { acted_on: '2027-01-15', filed_on: '2027-01-20', filed_at: '10:00' }
    expect(await move('start_hours', hearing)).toMatchObject({ ok: true })
    const tz = await townTimeZone(handle.db, signal)
    expect(await clockOf(XX_HOURS)).toMatchObject({
      lengthUnit: 'hours',
      startAt: localToUtc(d('2027-01-20'), 10 * 60, tz),
      dueAt: localToUtc(d('2027-01-18'), 10 * 60, tz),
      computedDue: '2027-01-18',
      currentDue: '2027-01-18',
    })
  })
})
