import { sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { caseTableOf } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { openHookCase, setupHookWorld } from '@/test/hookWorld'
import { at16, eventRows, type LifecycleWorld } from '@/test/lifecycleFixtures'
import { runWhileCaseLocked } from '@/test/lockOrder'
import {
  XX_APPEAL_CHILD_OF,
  XX_CHILDREN_PACK,
  XX_RECONSIDERATION_OPENED,
} from '@/test/packs/xx/vocabulary/linksChildren'
import { submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

let handle: TestDb
let world: LifecycleWorld
let parent: CaseRef
let child: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db, XX_CHILDREN_PACK)
  parent = await openHookCase(handle.db, world, '2027-04-01')
  child = await openHookCase(handle.db, world, '2027-04-05')
  await handle.db.transaction((tx) =>
    linkCases(tx, {
      linkKind: XX_APPEAL_CHILD_OF,
      from: child,
      to: parent,
      targetTransitionId: null,
      createdOn: '2027-04-05' as CivilDate,
    }),
  )
  await submitPanelForm(
    handle.db,
    world.staff,
    parent,
    'decide_with_conditions',
    { acted_on: '2027-04-10', conditions: 'Fence the yard\nPlant trees' },
    at16('2027-04-10'),
  )
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function closeChild(tx: Tx): Promise<unknown[]> {
  return (
    await tx.execute(
      sql`update ${caseTableOf(child.kind)} set state = 'withdrawn', state_category = 'closed_other' where id = ${child.id} returning id`,
    )
  ).rows
}

describe('emit_on_children with openOnly and a child closing at the same time', () => {
  it('does not reach a child that closed while the emit waited for its row', async () => {
    const reconsider = () =>
      submitPanelForm(
        handle.db,
        world.staff,
        parent,
        'reconsider_children',
        { acted_on: '2027-05-01' },
        at16('2027-05-01'),
      )
    const outcome = await runWhileCaseLocked(handle.db, child, reconsider, closeChild)
    expect(outcome).toMatchObject({ finishedWhileLocked: false, rowFreeToHolder: true })
    expect(outcome.result).toMatchObject({ ok: true })
    expect((await eventRows(handle.db, child)).map(([key]) => key)).not.toContain(
      XX_RECONSIDERATION_OPENED,
    )
  })
})
