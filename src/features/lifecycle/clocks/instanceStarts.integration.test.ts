import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { clocks } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { instanceDuesFor } from '@/features/lifecycle/vocabulary/clockStarts/instanceClocks'
import { activePack, setActivePackForTest } from '@/features/packs/registry'
import { applyRuleTransition } from '@/features/packs/ruleTransitions'
import { makeTestDb, type TestDb } from '@/test/db'
import { insertFixtureCase } from '@/test/lifecycleKindFixtures'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import {
  INSTANCE_CLOCK,
  withClockStartRules,
  withInstanceClock,
  XX_INSTANCE_WINDOW,
  XX_INSTANCES_CASE,
} from '@/test/packs/xx/vocabulary/clockStarts'
import { submitPanelForm } from '@/test/panelForm'
import { staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const at = (day: string) => new Date(`${day}T16:00:00Z`)

let handle: TestDb
let staff: Actor
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(XX_LIFECYCLE)
  ref = await insertFixtureCase(handle.db, XX_INSTANCES_CASE)
  setActivePackForTest(withInstanceClock(activePack()))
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

function move(key: string, on: string, entries: Record<string, string> = {}) {
  return submitPanelForm(handle.db, staff, ref, key, { acted_on: on, ...entries }, at(on))
}

async function windows() {
  const rows = await handle.db
    .select()
    .from(clocks)
    .where(and(eq(clocks.caseId, ref.id), eq(clocks.ruleKey, XX_INSTANCE_WINDOW)))
    .orderBy(clocks.createdAt)
  return rows.map((c) => [c.instanceKey, c.status])
}

describe('starting a second instance of a running clock rule', () => {
  it('starts a clock for each instance a move names', async () => {
    expect(await move('open_permit', '2027-02-01', { permit: 'a' })).toMatchObject({ ok: true })
    expect(await move('open_permit', '2027-02-02', { permit: 'b' })).toMatchObject({ ok: true })
    expect(await windows()).toEqual([
      ['a', 'running'],
      ['b', 'running'],
    ])
  })

  it('does not start the same instance twice while it runs', async () => {
    await move('open_permit', '2027-02-01', { permit: 'a' })
    await move('open_permit', '2027-02-02', { permit: 'a' })
    expect(await windows()).toEqual([['a', 'running']])
  })

  it('does not start an unkeyed clock while any clock of the rule runs', async () => {
    await move('open_permit', '2027-02-01', { permit: 'a' })
    await move('open_unkeyed', '2027-02-02')
    await move('open_unkeyed', '2027-02-03')
    expect(await windows()).toEqual([['a', 'running']])
  })

  it('keeps each instance when a rule switch replaces its clocks', async () => {
    await move('open_permit', '2027-02-01', { permit: 'a' })
    await move('open_permit', '2027-02-02', { permit: 'b' })
    const v2 = { ...INSTANCE_CLOCK, version: 2, length: { unit: 'days', value: 45 } } as const
    setActivePackForTest(withClockStartRules(activePack(), [v2], []))
    const switched = await applyRuleTransition(
      handle.db,
      { kind: 'system', job: 'rules:migrate' },
      {
        id: 'xx.inst.window_v2',
        ruleKey: XX_INSTANCE_WINDOW,
        fromVersion: 1,
        toVersion: 2,
        policy: 'switch',
        reason: 'The window grows to 45 days.',
      },
      signal,
    )
    expect(switched).toEqual({ ok: true, value: { affected: 2 } })
    expect((await windows()).map((w) => w.join(' ')).sort()).toEqual([
      'a running',
      'a superseded',
      'b running',
      'b superseded',
    ])
    const dues = await instanceDuesFor(handle.db, 'enforcement_case', [ref.id])
    expect([...dues.keys()].sort()).toEqual(['a', 'b'])
  })
})
