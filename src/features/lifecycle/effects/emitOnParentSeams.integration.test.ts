import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { setActivePackForTest } from '@/features/packs/registry'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { hookSteps } from '@/test/hookCaseSteps'
import { openHookCase, setupHookWorld } from '@/test/hookWorld'
import type { LifecycleWorld } from '@/test/lifecycleFixtures'
import { XX_EMIT_TARGETS, XX_HEARD_WITH } from '@/test/packs/xx/emitTargets'
import { XX_CHALLENGE_LINK, XX_CHALLENGE_TYPE_KEY } from '@/test/packs/xx/hookKeys'
import { XX_HOOK_TYPE, XX_HOOK_TYPE_KEY } from '@/test/packs/xx/hookLifecycle'
import { XX_AFTER_RULING_KEY, XX_RULED } from '@/test/packs/xx/outcomeOnParent'
import type { CivilDate } from '@/types/civilDate'

const calls = vi.hoisted((): [string, string, string[], string | null][] => [])

function recorder(name: string) {
  return (
    _tx: unknown,
    ref: { id: string },
    events: readonly { key: string }[],
    entered: string | null,
  ): Promise<void> => {
    calls.push([name, ref.id, events.map((e) => e.key), entered])
    return Promise.resolve()
  }
}

vi.mock('@/features/lifecycle/holds/holdKindRules', () => ({
  releaseHoldsOnEvents: recorder('releaseHoldsOnEvents'),
}))
vi.mock('@/features/lifecycle/links/memberDelivery', () => ({
  deliverAfterEvents: recorder('deliverAfterEvents'),
}))
vi.mock('@/features/vesting/vestingEvents', () => ({
  applyVestingEvents: recorder('applyVestingEvents'),
}))

const COURT = { kind: 'reserved', actor: 'court' } as const

let handle: TestDb
let world: LifecycleWorld
let parent: CaseRef
let child: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db, XX_EMIT_TARGETS)
  await saveAndPublish(handle.db, world.admin, 'application_type', XX_HOOK_TYPE_KEY, {
    ...XX_HOOK_TYPE,
    bindings: [...XX_HOOK_TYPE.bindings, XX_AFTER_RULING_KEY],
  })
  parent = await openHookCase(handle.db, world, '2027-04-01')
  child = await openHookCase(handle.db, world, '2027-04-01', XX_CHALLENGE_TYPE_KEY)
  await handle.db.transaction((tx) =>
    linkCases(tx, {
      linkKind: XX_CHALLENGE_LINK,
      from: child,
      to: parent,
      targetTransitionId: null,
      createdOn: '2027-04-10' as CivilDate,
    }),
  )
  calls.length = 0
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('an event emit_on_parent writes on the parent', () => {
  it("reaches the parent's seams with no entered category", async () => {
    await hookSteps(handle.db, world).moveOn(child, 'rule', '2027-05-05', {
      decidedBy: COURT,
      payload: { outcome: 'rehearing_denied' },
    })
    expect(calls.filter(([, id]) => id === parent.id)).toEqual([
      ['releaseHoldsOnEvents', parent.id, [XX_RULED], null],
      ['deliverAfterEvents', parent.id, [XX_RULED], null],
      ['applyVestingEvents', parent.id, [XX_RULED], null],
    ])
  })

  it("reaches the linked case's seams with no entered category, and not the parent's", async () => {
    const heard = await openHookCase(handle.db, world, '2027-04-01')
    await handle.db.transaction((tx) =>
      linkCases(tx, {
        linkKind: XX_HEARD_WITH,
        from: child,
        to: heard,
        targetTransitionId: null,
        createdOn: '2027-04-10' as CivilDate,
      }),
    )
    calls.length = 0
    await hookSteps(handle.db, world).moveOn(child, 'rule_heard_with', '2027-05-05', {
      decidedBy: COURT,
      payload: { outcome: 'rehearing_denied' },
    })
    expect(calls.filter(([, id]) => id !== child.id)).toEqual([
      ['releaseHoldsOnEvents', heard.id, [XX_RULED], null],
      ['deliverAfterEvents', heard.id, [XX_RULED], null],
      ['applyVestingEvents', heard.id, [XX_RULED], null],
    ])
  })
})
