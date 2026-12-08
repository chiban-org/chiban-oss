import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { clockAdjustments, clocks } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { activePack, setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { insertFixtureCase } from '@/test/lifecycleKindFixtures'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import { XX_DA_MILESTONE } from '@/test/packs/xx/vocabulary/clockStarts'
import {
  MILESTONE_RELEASE_DAYS,
  withHeldMilestones,
  XX_HELD_AGREEMENT,
} from '@/test/packs/xx/vocabulary/heldMilestones'
import { submitPanelForm } from '@/test/panelForm'
import { staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const at = (day: string) => new Date(`${day}T16:00:00Z`)
const MILESTONES = 'phase_one | Phase one | 2027-06-01\nphase_two | Phase two | 2028-06-01'

let handle: TestDb
let staff: Actor
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(XX_LIFECYCLE)
  ref = await insertFixtureCase(handle.db, XX_HELD_AGREEMENT)
  setActivePackForTest(withHeldMilestones(activePack()))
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
  return submitPanelForm(handle.db, staff, ref, key, entries, at(entries.acted_on ?? '2027-03-01'))
}

async function milestones() {
  return await handle.db
    .select()
    .from(clocks)
    .where(and(eq(clocks.caseId, ref.id), eq(clocks.ruleKey, XX_DA_MILESTONE)))
    .orderBy(clocks.instanceKey)
}

async function stayBothMilestones() {
  expect(
    await move('set_milestones', { acted_on: '2027-03-01', milestones: MILESTONES }),
  ).toMatchObject({ ok: true })
  expect(await move('stay_milestones', { acted_on: '2027-03-10' })).toMatchObject({ ok: true })
  expect((await milestones()).map((c) => c.status)).toEqual(['stopped', 'stopped'])
}

describe('a hold released over several paused milestones', () => {
  it('meets only the milestone whose completion was recorded during the hold', async () => {
    await stayBothMilestones()
    expect(
      await move('meet_milestone', { acted_on: '2027-03-15', milestone: 'phase_one' }),
    ).toMatchObject({ ok: true })
    expect(await move('resume_milestones', { acted_on: '2027-03-20' })).toMatchObject({ ok: true })
    expect((await milestones()).map((c) => [c.instanceKey, c.status])).toEqual([
      ['phase_one', 'met'],
      ['phase_two', 'running'],
    ])
  })

  it('adds the release days to every milestone it resumes', async () => {
    await stayBothMilestones()
    expect(await move('resume_milestones', { acted_on: '2027-03-20' })).toMatchObject({ ok: true })
    const resumed = await milestones()
    expect(resumed.map((c) => [c.instanceKey, c.status, c.currentDue])).toEqual([
      ['phase_one', 'running', '2027-06-18'],
      ['phase_two', 'running', '2028-06-18'],
    ])
    for (const clock of resumed) {
      const added = await handle.db
        .select({ days: clockAdjustments.days })
        .from(clockAdjustments)
        .where(eq(clockAdjustments.clockId, clock.id))
      expect(added.map((a) => a.days)).toContain(MILESTONE_RELEASE_DAYS)
    }
  })
})
