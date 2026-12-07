import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applications } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { runMove } from '@/features/lifecycle/runner/runMove'
import type { DeciderRef } from '@/features/lifecycle/runner/types'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { filedCase, playTo, publishReviewlessPermit } from '@/test/laterCallerFixtures'
import { XX_ISSUING_SLOT, XX_SLOT_DECIDER } from '@/test/packs/xx/slotDecider'
import type { CivilDate } from '@/types/civilDate'
import { err, ok } from '@/types/result'

const seam = vi.hoisted(() => ({
  calls: [] as { slot: string }[],
  others: [] as string[],
  admits: false,
}))

vi.mock('@/features/slots/deciderSlot', () => ({
  slotDeciderCheck: (_tx: unknown, _move: unknown, decider: { kind: string; slot?: string }) => {
    if (decider.slot === undefined) {
      seam.others.push(decider.kind)
      return Promise.resolve(ok(undefined))
    }
    seam.calls.push({ slot: decider.slot })
    return Promise.resolve(seam.admits ? ok(undefined) : err('forbidden'))
  },
  slotReasons: () => Promise.resolve([]),
}))

const signal = new AbortController().signal

let handle: TestDb
let world: AppLifecycleWorld
let permit: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_SLOT_DECIDER)
  await publishReviewlessPermit(handle.db, world)
  permit = await filedCase(handle.db, world, 'REV')
  await playTo(handle.db, world, permit, ['complete', 'decide'])
  seam.calls.length = 0
  seam.others.length = 0
  seam.admits = false
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function issueAs(decidedBy: DeciderRef) {
  const [row] = await handle.db
    .select({ rowVersion: applications.rowVersion })
    .from(applications)
    .where(eq(applications.id, permit.id))
  return await handle.db.transaction((tx) =>
    runMove(
      tx,
      {
        case: permit,
        transitionKey: 'issue',
        expectedRowVersion: row?.rowVersion ?? 0,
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

function issueBySlot(slot: string) {
  return issueAs({ kind: 'slot', slot, bindingId: randomUUID() })
}

describe('the slot seam for a decider that is not a slot', () => {
  it('reaches the seam with a person decider, so a slot held by a party can refuse the town', async () => {
    const moved = await issueAs({ kind: 'person', userId: world.staff.userId })
    expect(moved.ok).toBe(true)
    expect(seam.others).toEqual(['person'])
  })
})

describe('a slot decider on a move that names the slot', () => {
  it('reaches the slot seam, which refuses until slots are built', async () => {
    const moved = await issueBySlot(XX_ISSUING_SLOT)
    expect(moved.ok ? null : moved.error).toBe('forbidden')
    expect(seam.calls).toEqual([{ slot: XX_ISSUING_SLOT }])
  })

  it('records the move when the slot seam admits the decider', async () => {
    seam.admits = true
    const moved = await issueBySlot(XX_ISSUING_SLOT)
    expect(moved.ok).toBe(true)
    expect(seam.calls).toEqual([{ slot: XX_ISSUING_SLOT }])
  })

  it('refuses a slot the move does not name before the seam', async () => {
    seam.admits = true
    const moved = await issueBySlot('xx.other_office')
    expect(moved.ok ? null : moved.error).toBe('forbidden')
    expect(seam.calls).toEqual([])
  })
})
