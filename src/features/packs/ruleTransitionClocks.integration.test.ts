import { asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { ClockStatus } from '@/features/lifecycle/facts/types'
import { loadPack } from '@/features/packs/loadPack'
import { setActivePackForTest } from '@/features/packs/registry'
import { applyRuleTransition, previewRuleTransition } from '@/features/packs/ruleTransitions'
import { makeApplication } from '@/test/applicationFixtures'
import { closureLockFirst } from '@/test/caseLockRace'
import { makeTestDb, type TestDb } from '@/test/db'
import { type LifecycleWorld, setupLifecycleWorld } from '@/test/lifecycleFixtures'
import { runWhileCaseLocked, skipLockedRows } from '@/test/lockOrder'
import { XX_SR_TYPE_KEY } from '@/test/packs/xx/lifecycle'
import { XX_SR_RECORD_GRANT_KEY } from '@/test/packs/xx/lifecycleRules'
import { XX_RECORDING_EXTENDED, XX_RECORDING_EXTENSION } from '@/test/packs/xx/vocabulary/ruleReach'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const SYSTEM = { kind: 'system' as const, job: 'rules:migrate' }
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: LifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupLifecycleWorld(handle.db, XX_RECORDING_EXTENDED)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function grantedWithClock(
  startDate: string,
  due: string,
  status: ClockStatus = 'running',
): Promise<{ ref: CaseRef; clockId: string }> {
  const app = await makeApplication(
    handle.db,
    world,
    { state: 'land_board_granted' },
    new Date(`${startDate}T15:00:00Z`),
    XX_SR_TYPE_KEY,
  )
  const [clock] = await handle.db
    .insert(clocks)
    .values({
      caseKind: 'application',
      caseId: app.applicationId,
      ruleKey: XX_SR_RECORD_GRANT_KEY,
      ruleVersion: 1,
      packVersion: loadPack().version,
      startEvent: 'issued',
      startDate,
      lengthValue: 90,
      lengthUnit: 'days',
      countingMethod: '90 calendar days',
      computedDue: due,
      currentDue: due,
      status,
      source: 'pack_rule',
    })
    .returning({ id: clocks.id })
  return { ref: { kind: 'application', id: app.applicationId }, clockId: clock?.id ?? '' }
}

async function recordClocksOf(ref: CaseRef) {
  return await handle.db
    .select({
      id: clocks.id,
      ruleVersion: clocks.ruleVersion,
      status: clocks.status,
      startDate: clocks.startDate,
      currentDue: clocks.currentDue,
    })
    .from(clocks)
    .where(eq(clocks.caseId, ref.id))
    .orderBy(asc(clocks.ruleVersion))
}

describe('a rule transition limited to clocks started in a window (Vellmora Permit Act 46)', () => {
  it('previews only the case whose running clock started inside the window', async () => {
    const early = await grantedWithClock('2026-06-01', '2026-08-31')
    await grantedWithClock('2027-03-01', '2027-05-31')
    await grantedWithClock('2026-05-01', '2026-07-30', 'overdue')
    const preview = await previewRuleTransition(
      handle.db,
      XX_RECORDING_EXTENSION,
      d('2026-12-15'),
      signal,
      loadPack(),
    )
    expect(preview.affected).toEqual([
      expect.objectContaining({
        owner: early.ref,
        clockId: early.clockId,
        oldDue: '2026-08-31',
        newDue: '2026-09-29',
      }),
    ])
  })

  it('reads a window that opens on a date', async () => {
    await grantedWithClock('2026-06-01', '2026-08-31')
    const late = await grantedWithClock('2027-03-01', '2027-05-31')
    const preview = await previewRuleTransition(
      handle.db,
      {
        ...XX_RECORDING_EXTENSION,
        onlyClocks: { startedOnOrAfter: d('2027-01-01') },
      },
      d('2027-03-15'),
      signal,
      loadPack(),
    )
    expect(preview.affected.map((r) => r.clockId)).toEqual([late.clockId])
  })

  it('switches only the matching clock, and a repeated apply changes nothing', async () => {
    const early = await grantedWithClock('2026-06-01', '2026-08-31')
    const late = await grantedWithClock('2027-03-01', '2027-05-31')
    expect(
      await applyRuleTransition(handle.db, SYSTEM, XX_RECORDING_EXTENSION, signal, loadPack()),
    ).toEqual({ ok: true, value: { affected: 1 } })
    expect(await recordClocksOf(early.ref)).toEqual([
      expect.objectContaining({ id: early.clockId, ruleVersion: 1, status: 'superseded' }),
      expect.objectContaining({
        ruleVersion: 2,
        status: 'running',
        startDate: '2026-06-01',
        currentDue: '2026-09-29',
      }),
    ])
    const lateBefore = await recordClocksOf(late.ref)
    expect(lateBefore).toEqual([
      expect.objectContaining({ id: late.clockId, ruleVersion: 1, status: 'running' }),
    ])
    expect(
      await applyRuleTransition(handle.db, SYSTEM, XX_RECORDING_EXTENSION, signal, loadPack()),
    ).toEqual({ ok: false, error: 'already_applied' })
    const again = { ...XX_RECORDING_EXTENSION, id: 'xx.recording_extension_again' }
    expect(await applyRuleTransition(handle.db, SYSTEM, again, signal, loadPack())).toEqual({
      ok: true,
      value: { affected: 0 },
    })
    expect(await recordClocksOf(late.ref)).toEqual(lateBefore)
    expect(await recordClocksOf(early.ref)).toHaveLength(2)
  })

  it('switches an overdue clock when the window lists overdue', async () => {
    const lapsing = await grantedWithClock('2026-05-01', '2026-07-30', 'overdue')
    const both = {
      ...XX_RECORDING_EXTENSION,
      id: 'xx.recording_extension_overdue',
      onlyClocks: {
        startedOnOrBefore: d('2026-12-31'),
        statuses: ['running' as const, 'overdue' as const],
      },
    }
    expect(await applyRuleTransition(handle.db, SYSTEM, both, signal, loadPack())).toEqual({
      ok: true,
      value: { affected: 1 },
    })
    expect(await recordClocksOf(lapsing.ref)).toEqual([
      expect.objectContaining({ id: lapsing.clockId, ruleVersion: 1, status: 'superseded' }),
      expect.objectContaining({
        ruleVersion: 2,
        startDate: '2026-05-01',
        currentDue: '2026-08-31',
      }),
    ])
  })

  it('takes the closure lock before it locks the case it rewrites', async () => {
    const early = await grantedWithClock('2026-06-01', '2026-08-31')
    const race = await closureLockFirst(handle.db, early.ref, () =>
      applyRuleTransition(handle.db, SYSTEM, XX_RECORDING_EXTENSION, signal, loadPack()),
    )
    expect(race).toMatchObject({ waited: 'blocked', free: true })
    expect(race.result).toEqual({ ok: true, value: { affected: 1 } })
  })

  it('waits for the case it rewrites', async () => {
    const early = await grantedWithClock('2026-06-01', '2026-08-31')
    const outcome = await runWhileCaseLocked(
      handle.db,
      early.ref,
      () => applyRuleTransition(handle.db, SYSTEM, XX_RECORDING_EXTENSION, signal, loadPack()),
      (tx) => skipLockedRows(tx, early.ref),
    )
    expect(outcome.finishedWhileLocked).toBe(false)
    expect(outcome.result).toEqual({ ok: true, value: { affected: 1 } })
  })
})
