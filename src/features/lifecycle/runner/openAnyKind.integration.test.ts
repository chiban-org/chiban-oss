import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { enforcementCases } from '@/db/schema'
import { openCase as openEnforcementCase } from '@/features/enforcement/cases'
import type { CaseKind, CaseRef } from '@/features/lifecycle/caseRef'
import { loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { switchDefaults } from '@/features/lifecycle/facts/loadContext'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { runMove } from '@/features/lifecycle/runner/runMove'
import { sweepLifecycleOutcomes } from '@/features/lifecycle/runner/sweep'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { activePack, setActivePackForTest } from '@/features/packs/registry'
import { closureLockFirst } from '@/test/caseLockRace'
import { makeTestDb, type TestDb } from '@/test/db'
import { setupEnforcementWorld } from '@/test/enforcementFixtures'
import {
  insertFixtureCase,
  type KindFixtureOptions,
  lifecycleKindFixture,
  PROBE_CLOCK,
} from '@/test/lifecycleKindFixtures'
import { runWhileCaseLocked, skipLockedRows } from '@/test/lockOrder'
import { staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const at = (s: string) => new Date(`${s}T16:00:00Z`)
const PHASE_FIVE_KINDS = [
  'enforcement_case',
  'enforcement_order',
  'citation',
  'inspection',
  'records_request',
] as const
let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function fixtureCase(kind: CaseKind, options: KindFixtureOptions = {}): Promise<CaseRef> {
  return await insertFixtureCase(handle.db, lifecycleKindFixture(kind, options), options)
}

async function open(ref: CaseRef, on: string) {
  const staff = await staffActor(handle.db, 'admin')
  return await handle.db.transaction((tx) =>
    openCase(tx, staff, { case: ref, onDate: d(on), expectedRowVersion: 1 }, signal, at(on)),
  )
}

describe('every tabled case kind on the runner', () => {
  it.each(PHASE_FIVE_KINDS)('locks, opens and moves a %s', async (kind) => {
    const ref = await fixtureCase(kind)
    const opened = await open(ref, '2027-01-05')
    expect(opened).toMatchObject({ ok: true })
    expect(await loadCaseRow(handle.db, ref)).toMatchObject({ state: 'a', stateCategory: 'open' })
    expect(await caseEventsFor(handle.db, ref)).toContainEqual(
      expect.objectContaining({ key: 'received', effectiveOn: '2027-01-05' }),
    )
    const actorRole =
      kind === 'enforcement_case' || kind === 'enforcement_order' || kind === 'citation'
        ? 'staff'
        : kind === 'records_request'
          ? 'records_custodian'
          : kind === 'inspection'
            ? 'inspector'
            : 'admin'
    const staff = await staffActor(handle.db, actorRole)
    const moved = await handle.db.transaction((tx) =>
      runMove(
        tx,
        {
          case: ref,
          transitionKey: 'finish',
          expectedRowVersion: 2,
          payload: { acted_on: '2027-01-06' },
          effectiveOn: d('2027-01-06'),
          decidedBy: { kind: 'person', userId: staff.userId },
          recordedBy: staff,
        },
        signal,
        at('2027-01-06'),
      ),
    )
    expect(moved).toMatchObject({ ok: true, value: { toState: 'b' } })
    expect(await loadCaseRow(handle.db, ref)).toMatchObject({
      state: 'b',
      stateCategory: 'closed_other',
    })
  })

  it('starts the rules a lifecycle binds', async () => {
    const ref = await fixtureCase('records_request', { bound: true })
    await open(ref, '2027-01-05')
    expect(await clocksForCase(handle.db, ref)).toEqual([
      expect.objectContaining({
        ruleKey: PROBE_CLOCK,
        caseKind: 'records_request',
        caseId: ref.id,
        applicationId: null,
        currentDue: '2027-01-15',
      }),
    ])
  })

  it('starts no clock for a lifecycle that binds nothing', async () => {
    const ref = await fixtureCase('enforcement_order')
    await open(ref, '2027-01-05')
    expect(await clocksForCase(handle.db, ref)).toEqual([])
  })

  it('sweeps an elapsed by-law clock on a non-application kind', async () => {
    const ref = await fixtureCase('citation', { byLaw: true })
    await open(ref, '2027-01-05')
    const swept = await handle.db.transaction((tx) =>
      sweepLifecycleOutcomes(tx, d('2027-01-16'), signal, at('2027-01-16')),
    )
    expect(swept.fired).toContain(`citation:${ref.id}`)
    expect(await loadCaseRow(handle.db, ref)).toMatchObject({ state: 'b' })
  })

  it('loads a fact context for a non-application kind', async () => {
    const ref = await fixtureCase('inspection')
    await open(ref, '2027-01-05')
    expect(await loadFactContext(handle.db, ref, signal, {}, at('2027-01-05'))).toMatchObject({
      events: [expect.objectContaining({ key: 'received' })],
      switches: switchDefaults(activePack().manifest.switches),
    })
  })

  it('reads a case row with no pinned lifecycle as no runner row', async () => {
    const world = await setupEnforcementWorld(handle.db)
    const opened = await openEnforcementCase(
      handle.db,
      world.staff,
      { locationText: '2 Legacy Rd' },
      signal,
    )
    if (!opened.ok) throw new Error('case not opened')
    const ref: CaseRef = { kind: 'enforcement_case', id: opened.value.caseId }
    await handle.db
      .update(enforcementCases)
      .set({ lifecycleKey: null, lifecycleVersion: null })
      .where(eq(enforcementCases.id, ref.id))
    expect(await loadCaseRow(handle.db, ref)).toBeNull()
  })

  it('opens a case only after a transaction holding its row lets go', async () => {
    const ref = await fixtureCase('records_request')
    const outcome = await runWhileCaseLocked(
      handle.db,
      ref,
      () => open(ref, '2027-01-05'),
      (tx) => skipLockedRows(tx, ref),
    )
    expect(outcome).toMatchObject({ finishedWhileLocked: false, rowFreeToHolder: true })
    expect(outcome.result).toMatchObject({ ok: true })
  })

  it('reads the project of an inspection through its application', async () => {
    const ref = await fixtureCase('inspection')
    expect((await loadCaseRow(handle.db, ref))?.projectId).toEqual(expect.any(String))
  })

  it('waits for an office closure edit before it opens a case', async () => {
    const ref = await fixtureCase('enforcement_case')
    const { waited, free, result } = await closureLockFirst(handle.db, ref, () =>
      open(ref, '2027-01-05'),
    )
    expect(result).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })
})
