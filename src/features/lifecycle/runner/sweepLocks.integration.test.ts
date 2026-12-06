import { sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { adjustClock } from '@/features/clocks/adjustClock'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { lockClosuresExclusive } from '@/features/officeClosures/closureLock'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  at16,
  type LifecycleWorld,
  move,
  openSiteReview,
  setupLifecycleWorld,
} from '@/test/lifecycleFixtures'
import { blockedOrSettled, heldBeforeCommit, holdOpen } from '@/test/lockWait'
import { EXTENSIONS_ON } from '@/test/packs/xx/runnerVariants'
import type { CivilDate } from '@/types/civilDate'
import { ok } from '@/types/result'
import { sweepLifecycleOutcomes } from './sweep'

const signal = new AbortController().signal

let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupLifecycleWorld(handle.db)
  ref = await openSiteReview(handle.db, world, '2027-01-04')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function decisionClock() {
  const [clock] = await clocksForCase(handle.db, ref)
  return clock!
}

async function heldExtension(days: number) {
  const gate = heldBeforeCommit(handle.db)
  const adjusted = adjustClock(
    gate.db,
    world.staff,
    { clockId: (await decisionClock()).id, kind: 'extension', days, reason: 'Board asked' },
    signal,
  )
  await gate.written
  return { adjusted, commit: () => gate.commit() }
}

const takeUp = () => move(handle.db, world, ref, 'take_up', {}, '2027-01-15')

async function caseRowIsFree(): Promise<boolean> {
  try {
    await handle.db.transaction((tx) =>
      tx.execute(sql`select id from applications where id = ${ref.id} for update nowait`),
    )
    return true
  } catch {
    return false
  }
}

async function underClosure(work: () => Promise<unknown>) {
  const closure = await holdOpen(handle.db, (tx) => lockClosuresExclusive(tx))
  const running = work()
  const waited = await blockedOrSettled(handle.db, running)
  const free = await caseRowIsFree()
  await closure.commit()
  return { waited, free, done: await running }
}

describe('an office closure beside the runner', () => {
  it('makes a move wait for the closure before it locks the case', async () => {
    const { waited, free, done } = await underClosure(takeUp)
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
    expect(done).toMatchObject({ ok: true })
  })

  it('makes the sweep wait for the closure before it locks the case', async () => {
    await takeUp()
    const { waited, free, done } = await underClosure(() =>
      handle.db.transaction((tx) =>
        sweepLifecycleOutcomes(tx, '2027-02-16' as CivilDate, signal, at16('2027-02-16')),
      ),
    )
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
    expect(done).toMatchObject({ fired: [expect.any(String)] })
  })
})

describe('a staff extension racing the runner', () => {
  beforeEach(takeUp)

  it('keeps the sweep from firing on a clock extended before it locked the clock', async () => {
    const held = await heldExtension(7)
    const swept = handle.db.transaction((tx) =>
      sweepLifecycleOutcomes(tx, '2027-02-16' as CivilDate, signal, at16('2027-02-16')),
    )
    await blockedOrSettled(handle.db, swept)
    held.commit()
    expect(await held.adjusted).toEqual(ok({ newDue: '2027-02-22' }))
    expect(await swept).toEqual({ fired: [], noOutcome: [], feesDeferred: [], failures: [] })
    expect(await decisionClock()).toMatchObject({ status: 'running', currentDue: '2027-02-22' })
    expect(await loadCaseRow(handle.db, ref)).toMatchObject({ state: 'before_land_board' })
  })

  it('adds an extension effect on top of a concurrent staff extension', async () => {
    setActivePackForTest(EXTENSIONS_ON)
    const held = await heldExtension(7)
    const extended = move(handle.db, world, ref, 'extend_review', {}, '2027-02-01')
    await blockedOrSettled(handle.db, extended)
    held.commit()
    expect(await held.adjusted).toEqual(ok({ newDue: '2027-02-22' }))
    expect((await extended).ok).toBe(true)
    expect(await decisionClock()).toMatchObject({ currentDue: '2027-03-08' })
  })
})
