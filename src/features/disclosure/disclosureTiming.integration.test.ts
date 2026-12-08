import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import type { DisclosureRule } from '@/features/packs/schema/disclosureRules'
import { makeTestDb, type TestDb } from '@/test/db'
import { hookSteps } from '@/test/hookCaseSteps'
import { openHookCase, setupHookWorld } from '@/test/hookWorld'
import type { LifecycleWorld } from '@/test/lifecycleFixtures'
import { XX_RECORDS_ACT_3 } from '@/test/packs/xx/disclosure'
import { XX_STAY_KIND } from '@/test/packs/xx/holdKinds'
import { XX_HOOK_OPENED, XX_HOOK_PACK } from '@/test/packs/xx/hookLifecycle'
import { disclosedSql } from './disclosedSql'

function packWith(disclosable: DisclosureRule['disclosable']): StatePack {
  return {
    ...XX_HOOK_PACK,
    manifest: {
      ...XX_HOOK_PACK.manifest,
      holdKinds: (XX_HOOK_PACK.manifest.holdKinds ?? []).map((k) =>
        k.key === XX_STAY_KIND ? { ...k, releaseOn: { events: [XX_HOOK_OPENED] } } : k,
      ),
      disclosure: [{ caseKind: 'application', disclosable, citation: XX_RECORDS_ACT_3 }],
    },
  }
}

let handle: TestDb
let world: LifecycleWorld

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function start(pack: StatePack) {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db, pack)
  return hookSteps(handle.db, world)
}

async function listed(): Promise<string[]> {
  const rows = await handle.db
    .select({ id: applications.id })
    .from(applications)
    .where(disclosedSql('application', applications.id))
  return rows.map((r) => r.id)
}

describe('when the move refreshes disclosure', () => {
  it('reads the holds a move releases after its events', async () => {
    const steps = await start(packWith({ fact: 'hold', kind: XX_STAY_KIND, active: true }))
    const ref = await openHookCase(handle.db, world, '2027-04-01')
    await steps.moveOn(ref, 'stay', '2027-04-02')
    expect(await listed()).toEqual([ref.id])
    await steps.moveOn(ref, 'open_case', '2027-04-03')
    expect(await listed()).toEqual([])
  })
})
