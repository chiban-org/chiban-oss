import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { adjustClock } from '@/features/clocks/adjustClock'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { evaluateCondition, loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { hookSteps } from '@/test/hookCaseSteps'
import { openHookCase, setupHookWorld } from '@/test/hookWorld'
import type { LifecycleWorld } from '@/test/lifecycleFixtures'
import { XX_HOOK_ANSWER_KEY } from '@/test/packs/xx/hookLifecycle'
import { ANSWER_SIXTY_DAYS } from '@/test/packs/xx/hookVariants'
import type { CivilDate } from '@/types/civilDate'
import { activeHolds, placeHold, releaseHold } from './caseHolds'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const at = (day: string) => new Date(`${day}T16:00:00Z`)
const STAY = 'xx.stay'

let handle: TestDb
let world: LifecycleWorld
let parent: CaseRef
let childA: CaseRef
let childB: CaseRef
const steps = () => hookSteps(handle.db, world)

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db, ANSWER_SIXTY_DAYS)
  parent = await openHookCase(handle.db, world, '2027-04-01')
  childA = await openHookCase(handle.db, world, '2027-04-01')
  childB = await openHookCase(handle.db, world, '2027-04-01')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function hold(source: CaseRef, date: string, onCase: CaseRef = parent) {
  return await handle.db.transaction((tx) =>
    placeHold(
      tx,
      { case: onCase, holdKind: STAY, source, placedOn: d(date), byTransitionId: null },
      signal,
    ),
  )
}

async function release(holdId: string, date: string) {
  return await handle.db.transaction((tx) =>
    releaseHold(tx, { holdId, releasedOn: d(date), byTransitionId: null }, world.staff, signal),
  )
}

async function holdId(source: CaseRef, date: string): Promise<string> {
  const placed = await hold(source, date)
  return placed.ok ? placed.value.holdId : ''
}

describe('holds pausing a clock', () => {
  beforeEach(async () => {
    await steps().moveOn(parent, 'open_case', '2027-04-01')
  })

  it('keeps the clock paused after releasing one of two holds', async () => {
    const a = await holdId(childA, '2027-04-11')
    await holdId(childB, '2027-04-21')
    await release(a, '2027-05-01')
    expect(await steps().clockOf(parent, XX_HOOK_ANSWER_KEY)).toEqual({
      status: 'stopped',
      currentDue: '2027-05-31',
    })
  })

  it('extends by the union, 30 days, when the last hold is released', async () => {
    const a = await holdId(childA, '2027-04-11')
    const b = await holdId(childB, '2027-04-21')
    await release(a, '2027-05-01')
    await release(b, '2027-05-11')
    expect(await steps().clockOf(parent, XX_HOOK_ANSWER_KEY)).toEqual({
      status: 'running',
      currentDue: '2027-06-30',
    })
    expect(await steps().adjustmentsOf(parent, XX_HOOK_ANSWER_KEY)).toEqual([
      { kind: 'tolling', days: 30 },
    ])
  })

  it('refuses a second active hold of one kind from one source', async () => {
    await hold(childA, '2027-04-11')
    const again = await hold(childA, '2027-04-12')
    expect(again.ok ? null : again.error).toBe('hold_exists')
  })

  it('counts a backdated release from its entered date', async () => {
    const a = await holdId(childA, '2027-04-11')
    await release(a, '2027-04-21')
    expect(await steps().clockOf(parent, XX_HOOK_ANSWER_KEY)).toEqual({
      status: 'running',
      currentDue: '2027-06-10',
    })
  })

  it('never resumes a waived clock', async () => {
    const clock = await steps().clockOf(parent, XX_HOOK_ANSWER_KEY)
    expect(clock).not.toBeNull()
    const ids = await handle.db.query.clocks.findMany({ columns: { id: true, caseId: true } })
    const clockId = ids.find((c) => c.caseId === parent.id)?.id ?? ''
    await adjustClock(
      handle.db,
      world.staff,
      { clockId, kind: 'waiver', reason: 'Applicant waived the deadline.' },
      signal,
    )
    const a = await holdId(childA, '2027-04-11')
    await release(a, '2027-05-01')
    expect(await steps().clockOf(parent, XX_HOOK_ANSWER_KEY)).toMatchObject({ status: 'stopped' })
  })

  it('reads the hold fact and lists the active holds', async () => {
    await hold(childA, '2027-04-11')
    const ctx = await loadFactContext(handle.db, parent, signal, {}, at('2027-04-12'))
    expect(evaluateCondition(ctx, { fact: 'hold', kind: STAY, active: true })).toBe(true)
    expect(evaluateCondition(ctx, { fact: 'hold', kind: STAY, active: false })).toBe(false)
    expect((await activeHolds(handle.db, parent)).map((h) => h.holdKind)).toEqual([STAY])
  })

  it('blocks a move the hold kind names', async () => {
    await hold(childA, '2027-04-11')
    const blocked = await steps().tryMove(parent, 'grant', '2027-04-12', { now: at('2027-04-12') })
    expect(blocked.ok ? null : blocked.error).toBe('blocked_by_hold')
  })
})

describe('holds across a start and through the effects', () => {
  it('starts a clock under an active hold stopped, and extends it on release', async () => {
    const fresh = await openHookCase(handle.db, world, '2027-04-14')
    const placed = await hold(childA, '2027-04-11', fresh)
    await steps().moveOn(fresh, 'open_case', '2027-04-14')
    expect(await steps().clockOf(fresh, XX_HOOK_ANSWER_KEY)).toMatchObject({ status: 'stopped' })
    await release(placed.ok ? placed.value.holdId : '', '2027-04-24')
    expect(await steps().clockOf(fresh, XX_HOOK_ANSWER_KEY)).toEqual({
      status: 'running',
      currentDue: '2027-06-24',
    })
  })

  it('places and releases through the effects on the case itself', async () => {
    const fresh = await openHookCase(handle.db, world, '2027-04-14')
    await steps().moveOn(fresh, 'open_case', '2027-04-14')
    await steps().moveOn(fresh, 'stay', '2027-04-21')
    await steps().moveOn(fresh, 'lift', '2027-05-01')
    expect(await steps().clockOf(fresh, XX_HOOK_ANSWER_KEY)).toEqual({
      status: 'running',
      currentDue: '2027-06-24',
    })
  })
})
