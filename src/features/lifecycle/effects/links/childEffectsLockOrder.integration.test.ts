import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { runMove } from '@/features/lifecycle/runner/runMove'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { openHookCase, setupHookWorld } from '@/test/hookWorld'
import { at16, eventRows, type LifecycleWorld } from '@/test/lifecycleFixtures'
import { runWhileCaseLocked, skipLockedRows } from '@/test/lockOrder'
import {
  XX_APPEAL_CHILD_OF,
  XX_CHILDREN_PACK,
  XX_RECONSIDERATION_OPENED,
} from '@/test/packs/xx/vocabulary/linksChildren'
import { submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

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

function decideAppeal() {
  return submitPanelForm(
    handle.db,
    world.staff,
    child,
    'decide_appeal',
    { acted_on: '2027-05-01', conditions: 'Fence the yard\nPlant six trees' },
    at16('2027-05-01'),
  )
}

function reconsider() {
  return handle.db.transaction(async (tx) => {
    const row = await lockCaseRow(tx, parent)
    return await runMove(
      tx,
      {
        case: parent,
        transitionKey: 'reconsider_children',
        expectedRowVersion: row?.rowVersion ?? 0,
        payload: { acted_on: '2027-05-01', note: 'Reconsider' },
        effectiveOn: '2027-05-01' as CivilDate,
        decidedBy: { kind: 'person', userId: world.staff.userId },
        recordedBy: world.staff,
      },
      signal,
      at16('2027-05-01'),
    )
  })
}

function isDeadlock(error: unknown): boolean {
  const found = error as { code?: string; cause?: { code?: string } }
  return found.code === '40P01' || found.cause?.code === '40P01'
}

async function withRetry<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (!isDeadlock(error)) throw error
    return await run()
  }
}

describe('child effects run at the same time', () => {
  it("completes the parent's reconsideration and the child's appeal decision", async () => {
    const [reconsidered, decided] = await Promise.all([
      withRetry(reconsider),
      withRetry(decideAppeal),
    ])
    expect(reconsidered).toMatchObject({ ok: true })
    expect(decided).toMatchObject({ ok: true })
    const keys = (await caseTransitionsFor(handle.db, parent)).map((t) => t.transitionKey)
    expect(keys).toEqual(expect.arrayContaining(['reconsider_children', 'amend_conditions']))
    expect((await eventRows(handle.db, child)).map(([key]) => key)).toContain(
      XX_RECONSIDERATION_OPENED,
    )
  })

  it('locks the parent before the child when the appeal decision amends the parent', async () => {
    const outcome = await runWhileCaseLocked(handle.db, parent, decideAppeal, (t) =>
      skipLockedRows(t, child),
    )
    expect(outcome).toMatchObject({ finishedWhileLocked: false, rowFreeToHolder: true })
    expect(outcome.result).toMatchObject({ ok: true })
  })

  it('reaches the child after locking the parent on the reconsideration', async () => {
    const reconsiderOnPanel = () =>
      submitPanelForm(
        handle.db,
        world.staff,
        parent,
        'reconsider_children',
        { acted_on: '2027-05-01' },
        at16('2027-05-01'),
      )
    const outcome = await runWhileCaseLocked(handle.db, child, reconsiderOnPanel, (t) =>
      skipLockedRows(t, parent),
    )
    expect(outcome).toMatchObject({ finishedWhileLocked: false, rowFreeToHolder: false })
    expect(outcome.result).toMatchObject({ ok: true })
  })
})
