import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { setActivePackForTest } from '@/features/packs/registry'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { hookSteps } from '@/test/hookCaseSteps'
import { openHookCase, setupHookWorld } from '@/test/hookWorld'
import type { LifecycleWorld } from '@/test/lifecycleFixtures'
import { XX_CHALLENGE_LINK, XX_CHALLENGE_TYPE_KEY } from '@/test/packs/xx/hookKeys'
import { XX_HOOK_TYPE, XX_HOOK_TYPE_KEY } from '@/test/packs/xx/hookLifecycle'
import { XX_AFTER_RULING_KEY, XX_OUTCOME_ON_PARENT } from '@/test/packs/xx/outcomeOnParent'
import type { CivilDate } from '@/types/civilDate'

const COURT = { kind: 'reserved', actor: 'court' } as const

let handle: TestDb
let world: LifecycleWorld
let parent: CaseRef
let child: CaseRef
const steps = () => hookSteps(handle.db, world)

const childMove = (key: string, date: string, payload: Record<string, unknown>) =>
  steps().moveOn(child, key, date, { decidedBy: COURT, payload })

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db, XX_OUTCOME_ON_PARENT)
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
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('emit_on_parent with the child outcome', () => {
  it('starts the parent window on a denial', async () => {
    await childMove('rule', '2027-05-05', { outcome: 'rehearing_denied' })
    expect(await steps().clockRows(parent, XX_AFTER_RULING_KEY)).toEqual([
      expect.objectContaining({ startDate: '2027-05-05', status: 'running' }),
    ])
  })

  it('starts none on a grant', async () => {
    await childMove('rule', '2027-05-05', { outcome: 'rehearing_granted' })
    expect(await steps().clockRows(parent, XX_AFTER_RULING_KEY)).toEqual([])
  })
})
