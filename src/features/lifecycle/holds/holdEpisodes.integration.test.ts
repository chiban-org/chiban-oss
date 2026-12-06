import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { hookSteps } from '@/test/hookCaseSteps'
import { openHookCase, setupHookWorld } from '@/test/hookWorld'
import type { LifecycleWorld } from '@/test/lifecycleFixtures'
import { XX_HOOK_ANSWER_KEY } from '@/test/packs/xx/hookLifecycle'
import { ANSWER_SIXTY_DAYS, hookPackWith } from '@/test/packs/xx/hookVariants'
import type { CivilDate } from '@/types/civilDate'
import { placeHold, releaseHold } from './caseHolds'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const STAY = 'xx.stay'

const ANSWER_ANCHORED_ON_RECEIPT = hookPackWith((r) =>
  r.key === XX_HOOK_ANSWER_KEY && r.kind === 'clock'
    ? { ...r, length: { unit: 'days', value: 60 }, anchorEvent: 'received' }
    : r,
)

let handle: TestDb
let world: LifecycleWorld
const steps = () => hookSteps(handle.db, world)

async function holdId(onCase: CaseRef, source: CaseRef, date: string): Promise<string> {
  const placed = await handle.db.transaction((tx) =>
    placeHold(
      tx,
      { case: onCase, holdKind: STAY, source, placedOn: d(date), byTransitionId: null },
      signal,
    ),
  )
  return placed.ok ? placed.value.holdId : ''
}

async function release(holdIdValue: string, date: string) {
  return await handle.db.transaction((tx) =>
    releaseHold(
      tx,
      { holdId: holdIdValue, releasedOn: d(date), byTransitionId: null },
      world.staff,
      signal,
    ),
  )
}

async function setup(pack: StatePack) {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db, pack)
}

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a second hold entered on the day the first is released', () => {
  let parent: CaseRef
  let childA: CaseRef
  let childB: CaseRef

  beforeEach(async () => {
    await setup(ANSWER_SIXTY_DAYS)
    parent = await openHookCase(handle.db, world, '2027-04-01')
    childA = await openHookCase(handle.db, world, '2027-04-01')
    childB = await openHookCase(handle.db, world, '2027-04-01')
    await steps().moveOn(parent, 'open_case', '2027-04-01')
  })

  it('credits the whole pause when B is entered before A is released', async () => {
    const a = await holdId(parent, childA, '2027-04-11')
    const b = await holdId(parent, childB, '2027-05-01')
    await release(a, '2027-05-01')
    await release(b, '2027-05-11')
    expect(await steps().clockOf(parent, XX_HOOK_ANSWER_KEY)).toEqual({
      status: 'running',
      currentDue: '2027-06-30',
    })
  })

  it('credits each pause once when A is released before B is entered', async () => {
    const a = await holdId(parent, childA, '2027-04-11')
    await release(a, '2027-05-01')
    const b = await holdId(parent, childB, '2027-05-01')
    await release(b, '2027-05-11')
    expect(await steps().clockOf(parent, XX_HOOK_ANSWER_KEY)).toEqual({
      status: 'running',
      currentDue: '2027-06-30',
    })
  })
})

describe('an anchored clock started under a hold that covers its anchor', () => {
  it('counts the pause from the anchored start date', async () => {
    await setup(ANSWER_ANCHORED_ON_RECEIPT)
    const fresh = await openHookCase(handle.db, world, '2027-04-01')
    const child = await openHookCase(handle.db, world, '2027-04-01')
    const placed = await holdId(fresh, child, '2027-04-03')
    await steps().moveOn(fresh, 'open_case', '2027-04-11')
    await release(placed, '2027-04-21')
    expect(await steps().adjustmentsOf(fresh, XX_HOOK_ANSWER_KEY)).toEqual([
      { kind: 'tolling', days: 18 },
    ])
  })

  it('keeps two holds active at the start in one episode when one is released first', async () => {
    await setup(ANSWER_ANCHORED_ON_RECEIPT)
    const fresh = await openHookCase(handle.db, world, '2027-04-01')
    const childA = await openHookCase(handle.db, world, '2027-04-01')
    const childB = await openHookCase(handle.db, world, '2027-04-01')
    const a = await holdId(fresh, childA, '2027-04-03')
    const b = await holdId(fresh, childB, '2027-04-08')
    await steps().moveOn(fresh, 'open_case', '2027-04-11')
    await release(a, '2027-04-08')
    await release(b, '2027-04-21')
    expect(await steps().adjustmentsOf(fresh, XX_HOOK_ANSWER_KEY)).toEqual([
      { kind: 'tolling', days: 18 },
    ])
  })
})
