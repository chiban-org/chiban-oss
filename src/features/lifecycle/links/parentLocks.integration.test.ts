import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { moveCase } from '@/features/lifecycle/kinds/moveCase'
import { runMove } from '@/features/lifecycle/runner/runMove'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { runWhileCaseLocked, skipLockedRows } from '@/test/lockOrder'
import { type ParentChain, parentChain } from '@/test/parentLockFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const at = (s: string) => new Date(`${s}T16:00:00Z`)
let handle: TestDb
let chain: ParentChain

beforeEach(async () => {
  handle = await makeTestDb()
  chain = await parentChain(handle.db, '2027-01-05')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function runMoveOnRequest(transitionKey: string) {
  return handle.db.transaction((tx) =>
    runMove(
      tx,
      {
        case: chain.request,
        transitionKey,
        expectedRowVersion: 2,
        payload: { acted_on: '2027-01-06' },
        effectiveOn: d('2027-01-06'),
        decidedBy: { kind: 'person', userId: chain.staff.userId },
        recordedBy: chain.staff,
      },
      signal,
      at('2027-01-06'),
    ),
  )
}

describe('parent before child', () => {
  it('locks every ancestor before the middle of a chain of moves', async () => {
    const outcome = await runWhileCaseLocked(
      handle.db,
      chain.parentCase,
      () =>
        handle.db.transaction((tx) =>
          moveCase(
            tx,
            chain.staff,
            { case: chain.request, purpose: 'respond', effectiveOn: d('2027-01-06') },
            signal,
            at('2027-01-06'),
          ),
        ),
      (t) => skipLockedRows(t, chain.order),
    )
    expect(outcome).toMatchObject({ finishedWhileLocked: false, rowFreeToHolder: true })
    expect(outcome.result).toMatchObject({ ok: true })
    expect(await loadCaseRow(handle.db, chain.parentCase)).toMatchObject({
      state: 'order_issued',
    })
  })

  it('locks the parent of a linked move before the case that move runs on', async () => {
    const outcome = await runWhileCaseLocked(
      handle.db,
      chain.parentCase,
      () => runMoveOnRequest('close_order'),
      (t) => skipLockedRows(t, chain.order),
    )
    expect(outcome).toMatchObject({ finishedWhileLocked: false, rowFreeToHolder: true })
    expect(outcome.result).toMatchObject({ ok: true, value: { toState: 'b' } })
  })

  it('locks the parent of a move_parent target before that target', async () => {
    const outcome = await runWhileCaseLocked(
      handle.db,
      chain.parentCase,
      () => runMoveOnRequest('push'),
      (t) => skipLockedRows(t, chain.order),
    )
    expect(outcome).toMatchObject({ finishedWhileLocked: false, rowFreeToHolder: true })
    expect(outcome.result).toMatchObject({ ok: true, value: { toState: 'b' } })
  })
})
