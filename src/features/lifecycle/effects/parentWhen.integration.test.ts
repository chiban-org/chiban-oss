import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { activeHolds } from '@/features/lifecycle/holds/caseHolds'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { setActivePackForTest } from '@/features/packs/registry'
import type { FactCondition, LifecycleTransition, StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { hookSteps } from '@/test/hookCaseSteps'
import { openHookCase, setupHookWorld } from '@/test/hookWorld'
import type { LifecycleWorld } from '@/test/lifecycleFixtures'
import {
  XX_CHALLENGE_KEY,
  XX_CHALLENGE_LINK,
  XX_CHALLENGE_TYPE_KEY,
} from '@/test/packs/xx/hookKeys'
import { XX_HOOK_PACK } from '@/test/packs/xx/hookLifecycle'
import type { CivilDate } from '@/types/civilDate'

const COURT = { kind: 'reserved', actor: 'court' } as const
const STAY = 'xx.stay'

let handle: TestDb
let world: LifecycleWorld
let parent: CaseRef
let child: CaseRef
const steps = () => hookSteps(handle.db, world)

function challengeMove(t: LifecycleTransition, parentWhen: FactCondition): LifecycleTransition {
  if (t.key === 'file') {
    return {
      ...t,
      effects: [{ type: 'suspend_parent', holdKind: STAY, link: XX_CHALLENGE_LINK, parentWhen }],
    }
  }
  if (t.key === 'withdraw') {
    return {
      ...t,
      effects: [{ type: 'resume_parent', holdKind: STAY, link: XX_CHALLENGE_LINK, ifActive: true }],
    }
  }
  return t
}

function withParentWhen(parentWhen: FactCondition): StatePack {
  const m = XX_HOOK_PACK.manifest
  return {
    ...XX_HOOK_PACK,
    manifest: {
      ...m,
      lifecycles: (m.lifecycles ?? []).map((l) =>
        l.key === XX_CHALLENGE_KEY
          ? { ...l, transitions: l.transitions.map((t) => challengeMove(t, parentWhen)) }
          : l,
      ),
    },
  }
}

async function setup(parentWhen: FactCondition) {
  world = await setupHookWorld(handle.db, withParentWhen(parentWhen))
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
}

const parentMove = (key: string, date: string) => steps().moveOn(parent, key, date)
const childMove = (key: string, date: string) =>
  steps().tryMove(child, key, date, { decidedBy: COURT })
const activeHoldSources = async () =>
  (await activeHolds(handle.db, parent)).map((h) => ({ kind: h.holdKind, sourceId: h.sourceId }))

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('parentWhen and ifActive on parent effects', () => {
  it('skips suspend_parent when parentWhen is false on the parent', async () => {
    await setup({ fact: 'hold', kind: STAY, active: false })
    await parentMove('stay', '2027-04-11')
    expect((await childMove('file', '2027-05-01')).ok).toBe(true)
    expect(await activeHoldSources()).toEqual([{ kind: STAY, sourceId: parent.id }])
  })

  it('applies it when parentWhen is true', async () => {
    await setup({ fact: 'hold', kind: STAY, active: false })
    expect((await childMove('file', '2027-05-01')).ok).toBe(true)
    expect(await activeHoldSources()).toEqual([{ kind: STAY, sourceId: child.id }])
  })

  it('succeeds without a hold when resume_parent names ifActive', async () => {
    await setup({ fact: 'hold', kind: STAY, active: false })
    await parentMove('stay', '2027-04-11')
    await childMove('file', '2027-05-01')
    expect((await steps().tryMove(child, 'withdraw', '2027-05-10')).ok).toBe(true)
    expect(await activeHoldSources()).toEqual([{ kind: STAY, sourceId: parent.id }])
  })
})
