import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { activeHolds, releaseHold } from '@/features/lifecycle/holds/caseHolds'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { setActivePackForTest } from '@/features/packs/registry'
import type { LifecycleTransition, StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { hookSteps } from '@/test/hookCaseSteps'
import { openHookCase, setupHookWorld } from '@/test/hookWorld'
import type { LifecycleWorld } from '@/test/lifecycleFixtures'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import {
  XX_CHALLENGE_KEY,
  XX_CHALLENGE_LINK,
  XX_CHALLENGE_TYPE_KEY,
} from '@/test/packs/xx/hookKeys'
import { XX_HOOK_PACK } from '@/test/packs/xx/hookLifecycle'
import type { CivilDate } from '@/types/civilDate'

const COURT = { kind: 'reserved', actor: 'court' } as const
const STAY = 'xx.stay'
const signal = new AbortController().signal

let handle: TestDb
let world: LifecycleWorld
let parent: CaseRef
let child: CaseRef
const steps = () => hookSteps(handle.db, world)

function parentHoldMove(t: LifecycleTransition): LifecycleTransition {
  if (t.key === 'file') {
    return { ...t, effects: [{ type: 'place_hold', holdKind: STAY, target: 'parent' }] }
  }
  if (t.key === 'withdraw') {
    return {
      ...t,
      effects: [{ type: 'release_hold', holdKind: STAY, target: 'parent', ifActive: true }],
    }
  }
  return t
}

const PACK: StatePack = {
  ...XX_HOOK_PACK,
  manifest: {
    ...XX_HOOK_PACK.manifest,
    lifecycles: (XX_HOOK_PACK.manifest.lifecycles ?? []).map((l) =>
      l.key === XX_CHALLENGE_KEY ? { ...l, transitions: l.transitions.map(parentHoldMove) } : l,
    ),
  },
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db, PACK)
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
  await steps().tryMove(child, 'file', '2027-05-01', { decidedBy: COURT })
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('release_hold on the parent with ifActive', () => {
  it('succeeds when another writer releases the hold while the child move waits', async () => {
    const [hold] = await activeHolds(handle.db, parent)
    const sweep = await holdOpen(handle.db, async (tx) => {
      await tx.select().from(applications).where(eq(applications.id, parent.id)).for('update')
      await releaseHold(
        tx,
        { holdId: hold?.id ?? '', releasedOn: '2027-05-05' as CivilDate, byTransitionId: null },
        world.staff,
        signal,
      )
    })
    const running = steps().tryMove(child, 'withdraw', '2027-05-10')
    const waited = await blockedOrSettled(handle.db, running)
    await sweep.commit()
    expect(waited).toBe('blocked')
    expect((await running).ok).toBe(true)
    expect(await activeHolds(handle.db, parent)).toEqual([])
  })
})
