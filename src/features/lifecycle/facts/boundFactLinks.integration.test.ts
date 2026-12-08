import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { boundRulesOf } from '@/features/lifecycle/facts/boundFact'
import { endLink, linkCases } from '@/features/lifecycle/links/caseLinks'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { filedCase } from '@/test/laterCallerFixtures'
import { XX_PACK } from '@/test/packs/xx'
import { withPhaseFiveLinks } from '@/test/packs/xx/phaseFive'
import { XX_APPEAL_OF } from '@/test/packs/xx/phaseFourFields'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

const APPEAL_PACK: StatePack = {
  ...XX_PACK,
  manifest: { ...XX_PACK.manifest, linkKinds: withPhaseFiveLinks([XX_APPEAL_OF]) },
}

let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, APPEAL_PACK)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function appealOf(appeal: CaseRef, permit: CaseRef, on: string) {
  return await handle.db.transaction((tx) =>
    linkCases(tx, {
      linkKind: XX_APPEAL_OF.key,
      from: appeal,
      to: permit,
      targetTransitionId: null,
      createdOn: on as CivilDate,
    }),
  )
}

describe('the bound fact of an appeal case', () => {
  it('reads the permit its current appeal_of link targets, not an ended one', async () => {
    const ended = await filedCase(handle.db, world, 'BP')
    const current = await filedCase(handle.db, world, world.zbaTypeKey)
    const endedRules = await boundRulesOf(handle.db, ended, signal)
    const currentRules = await boundRulesOf(handle.db, current, signal)
    expect(endedRules).not.toEqual(currentRules)
    const appeal: CaseRef = { kind: 'appeal', id: randomUUID() }
    const { linkId } = await appealOf(appeal, ended, '2027-04-01')
    await handle.db.transaction((tx) => endLink(tx, linkId, '2027-04-05' as CivilDate))
    await appealOf(appeal, current, '2027-04-06')
    expect(await boundRulesOf(handle.db, appeal, signal)).toEqual(currentRules)
  })
})
