import { afterEach, describe, expect, it } from 'vitest'
import { summarizeApplications } from '@/features/applications/recordSource'
import { withheldByDeclaredRule } from '@/features/disclosure/withheld'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { hookSteps } from '@/test/hookCaseSteps'
import { openHookCase, setupHookWorld } from '@/test/hookWorld'
import type { LifecycleWorld } from '@/test/lifecycleFixtures'
import { XX_RECORDS_ACT_3 } from '@/test/packs/xx/disclosure'
import { XX_HOOK_OPENED, XX_HOOK_PACK } from '@/test/packs/xx/hookLifecycle'

const signal = new AbortController().signal

const WITHHELD_UNTIL_OPENED: StatePack = {
  ...XX_HOOK_PACK,
  manifest: {
    ...XX_HOOK_PACK.manifest,
    disclosure: [
      {
        caseKind: 'application',
        disclosable: { fact: 'event', event: XX_HOOK_OPENED, occurred: true },
        citation: XX_RECORDS_ACT_3,
      },
    ],
  },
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

async function publiclyListed(ref: CaseRef): Promise<string[]> {
  const rows = await summarizeApplications(handle.db, [ref.id], { kind: 'public' }, signal)
  return rows.map((r) => r.recordId)
}

describe('an application in the public parcel history', () => {
  it('stays off the public list while the application disclosure rule withholds it', async () => {
    const steps = await start(WITHHELD_UNTIL_OPENED)
    const ref = await openHookCase(handle.db, world, '2027-04-01')
    expect(await publiclyListed(ref)).toEqual([])
    expect(await withheldByDeclaredRule(handle.db, ref)).toBe(true)
    await steps.moveOn(ref, 'open_case', '2027-04-02')
    expect(await publiclyListed(ref)).toEqual([ref.id])
    expect(await withheldByDeclaredRule(handle.db, ref)).toBe(false)
  })

  it('stays on the staff list while withheld', async () => {
    await start(WITHHELD_UNTIL_OPENED)
    const ref = await openHookCase(handle.db, world, '2027-04-01')
    const rows = await summarizeApplications(
      handle.db,
      [ref.id],
      { kind: 'actor', actor: world.staff },
      signal,
    )
    expect(rows.map((r) => r.recordId)).toEqual([ref.id])
  })

  it('is listed when the pack declares no application disclosure rule', async () => {
    await start(XX_HOOK_PACK)
    const ref = await openHookCase(handle.db, world, '2027-04-01')
    expect(await publiclyListed(ref)).toEqual([ref.id])
    expect(await withheldByDeclaredRule(handle.db, ref)).toBe(false)
  })
})
