import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { caseTransitions, clocks } from '@/db/schema'
import { createClock } from '@/features/clocks/createClock'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { ADJUST_CLOCK } from '@/features/lifecycle/effects/adjustClockEffect'
import { EFFECTS } from '@/features/lifecycle/effects/registry'
import type { EffectContext } from '@/features/lifecycle/effects/types'
import { runHoldEffects } from '@/features/lifecycle/holds/holdEffectRun'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ClockRule, LifecycleTransition, StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { openHookCase, setupHookWorld } from '@/test/hookWorld'
import { at16, type LifecycleWorld, move } from '@/test/lifecycleFixtures'
import { XX_STAY_KIND } from '@/test/packs/xx/holdKinds'
import { XX_HOOK_ANSWER_KEY, XX_HOOK_KEY } from '@/test/packs/xx/hookKeys'
import { XX_HOOK_PACK } from '@/test/packs/xx/hookLifecycle'
import { XX_SR_CITATION } from '@/test/packs/xx/lifecycleRules'
import { submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'
import { ok } from '@/types/result'

const signal = new AbortController().signal

const DECIDE_AND_STAY: LifecycleTransition = {
  key: 'decide_and_stay',
  label: 'Decide and stay',
  from: 'open',
  to: { approve: 'granted' },
  action: { type: 'staff_action', outcomes: ['approve'] },
  actors: ['official'],
  purpose: 'decide',
  effects: [{ type: 'place_hold', holdKind: XX_STAY_KIND, target: 'self' }],
  citation: XX_SR_CITATION,
}

const DECIDING_HOOK: StatePack = {
  ...XX_HOOK_PACK,
  manifest: {
    ...XX_HOOK_PACK.manifest,
    lifecycles: (XX_HOOK_PACK.manifest.lifecycles ?? []).map((l) =>
      l.key === XX_HOOK_KEY ? { ...l, transitions: [...l.transitions, DECIDE_AND_STAY] } : l,
    ),
  },
}

let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db, DECIDING_HOOK)
  ref = await openHookCase(handle.db, world, '2027-04-01')
})
afterEach(async () => {
  vi.restoreAllMocks()
  setActivePackForTest(null)
  await handle.drop()
})

async function clockColumns(owner: CaseRef) {
  return await handle.db
    .select({ instanceKey: clocks.instanceKey, startAt: clocks.startAt, dueAt: clocks.dueAt })
    .from(clocks)
    .where(and(eq(clocks.caseKind, owner.kind), eq(clocks.caseId, owner.id)))
}

describe('the effect context', () => {
  it('carries the stored payload and the decider the form picked', async () => {
    const placeHold = vi.spyOn(EFFECTS.place_hold, 'apply')
    const sent = await submitPanelForm(
      handle.db,
      world.staff,
      ref,
      'decide_and_stay',
      { acted_on: '2027-04-10', outcome: 'approve', note: 'Stayed pending survey' },
      at16('2027-04-10'),
      { decidedBy: world.staff.userId },
    )
    expect(sent).toMatchObject({ ok: true })
    const [stored] = await handle.db
      .select({ payload: caseTransitions.payload, decidedBy: caseTransitions.decidedBy })
      .from(caseTransitions)
      .where(
        and(
          eq(caseTransitions.caseId, ref.id),
          eq(caseTransitions.transitionKey, 'decide_and_stay'),
        ),
      )
    const ctx = placeHold.mock.calls[0]?.[1]
    expect(ctx?.payload).toEqual(stored?.payload)
    expect(ctx?.decidedBy).toEqual(stored?.decidedBy)
    expect(ctx?.decidedBy).toEqual({ kind: 'person', userId: world.staff.userId })
  })

  it('gives a hold effect an empty payload and the law as decider', async () => {
    const seen: EffectContext[] = []
    vi.spyOn(ADJUST_CLOCK, 'apply').mockImplementation((_tx, ctx) => {
      seen.push(ctx)
      return Promise.resolve(ok(undefined))
    })
    const ran = await handle.db.transaction((tx) =>
      runHoldEffects(
        tx,
        {
          case: ref,
          specs: [
            {
              type: 'adjust_clock',
              clock: XX_HOOK_ANSWER_KEY,
              kind: 'tolling',
              days: 1,
              reason: 'x',
            },
          ],
          on: '2027-04-10' as CivilDate,
          actor: world.staff,
          transitionId: null,
        },
        signal,
      ),
    )
    expect(ran).toBe(true)
    expect(seen[0]?.payload).toEqual({})
    expect(seen[0]?.decidedBy).toEqual({ kind: 'reserved', actor: 'operation_of_law' })
  })

  it('leaves the instance key and the start and due instants empty on every clock it starts', async () => {
    expect(await move(handle.db, world, ref, 'refuse', {}, '2027-04-14')).toMatchObject({
      ok: true,
    })
    const rows = await clockColumns(ref)
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) expect(row).toEqual({ instanceKey: null, startAt: null, dueAt: null })
    const base = ruleByKey(loadPack(), XX_HOOK_ANSWER_KEY) as ClockRule
    await handle.db.transaction((tx) =>
      createClock(
        tx,
        {
          owner: ref,
          rule: { ...base, key: 'xx.hook.undated', length: { unit: 'none' } },
          facts: { classification: 'residential', dwellingUnits: null, afterTheFact: false },
          event: 'received',
          onDate: '2027-04-02' as CivilDate,
          pack: loadPack(),
        },
        signal,
      ),
    )
    const undated = (await clockColumns(ref)).at(-1)
    expect(undated).toEqual({ instanceKey: null, startAt: null, dueAt: null })
  })
})
