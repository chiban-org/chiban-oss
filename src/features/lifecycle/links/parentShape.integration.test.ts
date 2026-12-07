import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { hookSteps } from '@/test/hookCaseSteps'
import { openHookCase, setupHookWorld } from '@/test/hookWorld'
import type { LifecycleWorld } from '@/test/lifecycleFixtures'
import { XX_HOOK_OPENED, XX_HOOK_PACK } from '@/test/packs/xx/hookLifecycle'
import type { CivilDate } from '@/types/civilDate'
import { linkCases, parentLinkOf } from './caseLinks'

const XX_DEPENDS_ON = 'xx.depends_on'
const PACK: StatePack = {
  ...XX_HOOK_PACK,
  manifest: {
    ...XX_HOOK_PACK.manifest,
    linkKinds: [
      ...(XX_HOOK_PACK.manifest.linkKinds ?? []),
      {
        key: XX_DEPENDS_ON,
        label: 'Depends on',
        shape: 'prerequisite',
        from: 'application',
        to: 'application',
      },
    ],
  },
}

let handle: TestDb
let world: LifecycleWorld
let parent: CaseRef
let child: CaseRef
let prerequisite: CaseRef

async function link(linkKind: string, to: CaseRef): Promise<void> {
  await handle.db.transaction((tx) =>
    linkCases(tx, {
      linkKind,
      from: child,
      to,
      targetTransitionId: null,
      createdOn: '2027-04-01' as CivilDate,
    }),
  )
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db, PACK)
  parent = await openHookCase(handle.db, world, '2027-04-01')
  child = await openHookCase(handle.db, world, '2027-04-01')
  prerequisite = await openHookCase(handle.db, world, '2027-04-01')
  await link('xx.related', parent)
  await link(XX_DEPENDS_ON, prerequisite)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const eventKeys = async (ref: CaseRef) => (await caseEventsFor(handle.db, ref)).map((e) => e.key)

describe('a child with a newer prerequisite link', () => {
  it('finds its parent through the child-shaped link', async () =>
    expect(await parentLinkOf(handle.db, child)).toMatchObject({ toId: parent.id }))

  it('emits on the parent, not on the case it depends on', async () => {
    await hookSteps(handle.db, world).moveOn(child, 'open_case_and_tell_parent', '2027-04-02')
    expect({
      parent: await eventKeys(parent),
      prerequisite: await eventKeys(prerequisite),
    }).toEqual({
      parent: expect.arrayContaining([XX_HOOK_OPENED]),
      prerequisite: expect.not.arrayContaining([XX_HOOK_OPENED]),
    })
  })
})
