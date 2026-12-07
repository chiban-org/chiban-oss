import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applications } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { emitCaseEvent } from '@/features/lifecycle/events/caseEvents'
import { runMove } from '@/features/lifecycle/runner/runMove'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { filedCase, playTo, publishReviewlessPermit } from '@/test/laterCallerFixtures'
import type { CivilDate } from '@/types/civilDate'

const calls = vi.hoisted((): [string, string[], string | null][] => [])

function recorder(name: string) {
  return (
    _tx: unknown,
    _ref: unknown,
    events: readonly { key: string }[],
    entered: string | null,
  ): Promise<void> => {
    calls.push([name, events.map((e) => e.key), entered])
    return Promise.resolve()
  }
}

vi.mock('@/features/lifecycle/holds/holdKindRules', () => ({
  releaseHoldsOnEvents: recorder('releaseHoldsOnEvents'),
}))
vi.mock('@/features/lifecycle/links/memberDelivery', () => ({
  deliverAfterEvents: recorder('deliverAfterEvents'),
}))
vi.mock('@/features/vesting/vestingEvents', () => ({
  applyVestingEvents: recorder('applyVestingEvents'),
}))

const signal = new AbortController().signal

let handle: TestDb
let world: AppLifecycleWorld
let permit: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db)
  await publishReviewlessPermit(handle.db, world)
  permit = await filedCase(handle.db, world, 'REV')
  await playTo(handle.db, world, permit, ['complete', 'decide'])
  calls.length = 0
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function rowVersionOf(ref: CaseRef): Promise<number> {
  const [row] = await handle.db
    .select({ rowVersion: applications.rowVersion })
    .from(applications)
    .where(eq(applications.id, ref.id))
  return row?.rowVersion ?? 0
}

async function issueBy(decidedBy: Parameters<typeof runMove>[1]['decidedBy']) {
  const expectedRowVersion = await rowVersionOf(permit)
  return await handle.db.transaction((tx) =>
    runMove(
      tx,
      {
        case: permit,
        transitionKey: 'issue',
        expectedRowVersion,
        payload: { acted_on: '2027-04-15' },
        effectiveOn: '2027-04-15' as CivilDate,
        decidedBy,
        recordedBy: world.staff,
      },
      signal,
      at('2027-04-15'),
    ),
  )
}

describe('the seams after every move and event', () => {
  it('hands the move events to each seam in order', async () => {
    const issued = await issueBy({ kind: 'person', userId: world.staff.userId })
    expect(issued.ok).toBe(true)
    const keys = issued.ok ? issued.value.events.map((e) => e.key) : []
    expect(calls).toEqual([
      ['releaseHoldsOnEvents', keys, 'active'],
      ['deliverAfterEvents', keys, 'active'],
      ['applyVestingEvents', keys, 'active'],
    ])
    expect(keys).toContain('issued')
  })

  it('hands an engine event written outside a move to the same seams', async () => {
    await handle.db.transaction((tx) =>
      emitCaseEvent(tx, permit, 'hearing_held', '2027-04-06' as CivilDate, signal),
    )
    expect(calls.map(([, keys, entered]) => [keys, entered])).toEqual([
      [['hearing_held'], null],
      [['hearing_held'], null],
      [['hearing_held'], null],
    ])
  })

  it('refuses a slot decider until slots are built', async () => {
    const moved = await issueBy({ kind: 'slot', slot: 'xx.drb', bindingId: randomUUID() })
    expect(moved.ok ? null : moved.error).toBe('forbidden')
  })
})
