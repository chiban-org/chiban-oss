import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { clocks, officeClosures } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { moveProblemCopy } from '@/features/lifecycle/moveProblemCopy'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { moveOpenClocks } from '@/features/officeClosures/moveOpenClocks'
import { activePack, setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { insertFixtureCase } from '@/test/lifecycleKindFixtures'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import {
  withAgreement,
  XX_AGREEMENT,
  XX_DA_MILESTONE,
  XX_DA_PRODUCTION,
} from '@/test/packs/xx/vocabulary/clockStarts'
import { submitPanelForm } from '@/test/panelForm'
import { staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const at = (day: string) => new Date(`${day}T16:00:00Z`)
const SYSTEM = { kind: 'system', job: 'office-closure' } as const
const MILESTONES = 'phase_one | Phase one | 2027-06-01\nphase_two | Phase two | 2028-06-01'

let handle: TestDb
let staff: Actor
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(XX_LIFECYCLE)
  ref = await insertFixtureCase(handle.db, XX_AGREEMENT)
  setActivePackForTest(withAgreement(activePack()))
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

async function clocksOf(ruleKey: string) {
  return await handle.db
    .select()
    .from(clocks)
    .where(and(eq(clocks.caseId, ref.id), eq(clocks.ruleKey, ruleKey)))
    .orderBy(clocks.currentDue)
}

function move(key: string, entries: Record<string, string>) {
  return submitPanelForm(handle.db, staff, ref, key, entries, at(entries.acted_on ?? '2027-03-01'))
}

describe('clocks started from a list in a payload', () => {
  it('starts one clock of the rule for each milestone', async () => {
    expect(
      await move('set_milestones', { acted_on: '2027-03-01', milestones: MILESTONES }),
    ).toMatchObject({ ok: true })
    const started = await clocksOf(XX_DA_MILESTONE)
    expect(started.map((c) => [c.instanceKey, c.currentDue, c.status, c.lengthUnit])).toEqual([
      ['phase_one', '2027-06-01', 'running', 'stated_date'],
      ['phase_two', '2028-06-01', 'running', 'stated_date'],
    ])
  })

  it('refuses a list that repeats a key', async () => {
    const repeated = 'phase_one | Phase one | 2027-06-01\nphase_one | Again | 2028-06-01'
    expect(await move('set_milestones', { acted_on: '2027-03-01', milestones: repeated })).toEqual({
      ok: false,
      error: moveProblemCopy('duplicate_key'),
    })
    expect(await clocksOf(XX_DA_MILESTONE)).toEqual([])
  })

  it('refuses a milestone dated before the move', async () => {
    const early = 'phase_one | Phase one | 2027-02-01'
    expect(await move('set_milestones', { acted_on: '2027-03-01', milestones: early })).toEqual({
      ok: false,
      error: moveProblemCopy('milestone_before_move'),
    })
  })

  it('meets only the milestone the move names', async () => {
    await move('set_milestones', { acted_on: '2027-03-01', milestones: MILESTONES })
    expect(
      await move('meet_milestone', { acted_on: '2027-04-01', milestone: 'phase_one' }),
    ).toMatchObject({ ok: true })
    const after = await clocksOf(XX_DA_MILESTONE)
    expect(after.map((c) => [c.instanceKey, c.status, c.metOn])).toEqual([
      ['phase_one', 'met', '2027-04-01'],
      ['phase_two', 'running', null],
    ])
  })
})

describe('a length taken from the payload under a ceiling', () => {
  it('uses the stated date under the ceiling', async () => {
    expect(
      await move('state_production', { acted_on: '2027-01-04', produce_by: '2027-02-01' }),
    ).toMatchObject({ ok: true })
    const [clock] = await clocksOf(XX_DA_PRODUCTION)
    expect(clock).toMatchObject({
      lengthUnit: 'stated_date',
      lengthValue: null,
      currentDue: '2027-02-01',
    })
    const panel = await loadCasePanel(handle.db, ref, staff, signal, at('2027-01-05'))
    expect(panel?.clocks).toContainEqual(
      expect.objectContaining({ label: 'Records production date', due: '2027-02-01' }),
    )
  })

  it('caps a later stated date at the ceiling', async () => {
    await move('state_production', { acted_on: '2027-01-04', produce_by: '2027-03-01' })
    const [clock] = await clocksOf(XX_DA_PRODUCTION)
    expect(clock).toMatchObject({
      lengthUnit: 'business_days',
      lengthValue: 25,
      currentDue: '2027-02-08',
    })
    const panel = await loadCasePanel(handle.db, ref, staff, signal, at('2027-01-05'))
    expect(panel?.clocks).toContainEqual(
      expect.objectContaining({ label: 'Records production date', due: '2027-02-08' }),
    )
  })

  it('recounts a capped clock in its ceiling unit when the office closes, and leaves a stated date', async () => {
    await move('state_production', { acted_on: '2027-01-04', produce_by: '2027-03-01' })
    const before = await loadTownCalendar(handle.db, signal)
    await handle.db.insert(officeClosures).values({
      kind: 'one_off',
      closedOn: '2027-01-20',
      reason: 'Storm',
      addedOn: '2027-01-05',
      addedBy: staff.userId,
    })
    await handle.db.transaction(async (tx) => {
      const after = await loadTownCalendar(tx, signal)
      const today = '2027-01-20' as CivilDate
      await moveOpenClocks(tx, SYSTEM, { before, after }, today, signal, today)
    })
    const [clock] = await clocksOf(XX_DA_PRODUCTION)
    expect(clock?.currentDue).toBe('2027-02-09')
  })

  it('refuses a stated date before the move', async () => {
    expect(
      await move('state_production', { acted_on: '2027-01-11', produce_by: '2027-01-08' }),
    ).toEqual({ ok: false, error: moveProblemCopy('stated_before_move') })
  })
})
