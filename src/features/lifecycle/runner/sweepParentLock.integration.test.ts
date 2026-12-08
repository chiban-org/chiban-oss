import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { sweepCase } from '@/features/lifecycle/runner/sweep'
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

describe('sweeping a child whose by-law move reaches its parent', () => {
  it('locks the parent before a swept child whose by-law move reaches it', async () => {
    const outcome = await runWhileCaseLocked(
      handle.db,
      chain.parentCase,
      () =>
        handle.db.transaction((tx) =>
          sweepCase(tx, chain.order, d('2027-01-16'), signal, at('2027-01-16')),
        ),
      (t) => skipLockedRows(t, chain.order),
    )
    expect(outcome).toMatchObject({ finishedWhileLocked: false, rowFreeToHolder: true })
    expect(outcome.result.fired).toEqual([`enforcement_order:${chain.order.id}`])
    expect(await loadCaseRow(handle.db, chain.parentCase)).toMatchObject({
      state: 'order_issued',
    })
  })
})
