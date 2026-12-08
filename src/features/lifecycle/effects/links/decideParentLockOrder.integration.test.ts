import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { runMove } from '@/features/lifecycle/runner/runMove'
import { loadCaseRow, lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { openHookCase, setupHookWorld } from '@/test/hookWorld'
import { at16, type LifecycleWorld } from '@/test/lifecycleFixtures'
import { runWhileCaseLocked, skipLockedRows } from '@/test/lockOrder'
import { XX_CHALLENGE_TYPE_KEY } from '@/test/packs/xx/hookKeys'
import { XX_WRIT_OF, XX_WRIT_PACK } from '@/test/packs/xx/vocabulary/linksWrit'
import { submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

let handle: TestDb
let world: LifecycleWorld
let parent: CaseRef
let child: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupHookWorld(handle.db, XX_WRIT_PACK)
  parent = await openHookCase(handle.db, world, '2027-04-01')
  child = await openHookCase(handle.db, world, '2027-04-05', XX_CHALLENGE_TYPE_KEY)
  await handle.db.transaction((tx) =>
    linkCases(tx, {
      linkKind: XX_WRIT_OF,
      from: child,
      to: parent,
      targetTransitionId: null,
      createdOn: '2027-04-05' as CivilDate,
    }),
  )
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function grantWrit() {
  return submitPanelForm(
    handle.db,
    world.staff,
    child,
    'grant_writ',
    { ruled_on: '2027-05-03', outcome: 'granted', court: 'Vellmora Superior Court', docket: 'W-2' },
    at16('2027-05-03'),
  )
}

function noteParentFile() {
  return handle.db.transaction(async (tx) => {
    const row = await lockCaseRow(tx, parent)
    return await runMove(
      tx,
      {
        case: parent,
        transitionKey: 'note_file',
        expectedRowVersion: row?.rowVersion ?? 0,
        payload: { acted_on: '2027-05-03', note: 'Filed' },
        effectiveOn: '2027-05-03' as CivilDate,
        decidedBy: { kind: 'person', userId: world.staff.userId },
        recordedBy: world.staff,
      },
      signal,
      at16('2027-05-03'),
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

describe('decide_parent lock order', () => {
  it('locks the parent before the child on the generic panel', async () => {
    const outcome = await runWhileCaseLocked(handle.db, parent, grantWrit, (t) =>
      skipLockedRows(t, child),
    )
    expect(outcome).toMatchObject({ finishedWhileLocked: false, rowFreeToHolder: true })
    expect(outcome.result).toMatchObject({ ok: true })
    expect(await loadCaseRow(handle.db, parent)).toMatchObject({ state: 'granted' })
  })

  it('completes both the ruling and a parent move recorded at the same time', async () => {
    const [ruled, noted] = await Promise.all([withRetry(grantWrit), withRetry(noteParentFile)])
    expect(ruled).toMatchObject({ ok: true })
    expect(noted).toMatchObject({ ok: true })
    const keys = (await caseTransitionsFor(handle.db, parent)).map((t) => t.transitionKey)
    expect(keys).toEqual(expect.arrayContaining(['writ_decides', 'note_file']))
  })
})
