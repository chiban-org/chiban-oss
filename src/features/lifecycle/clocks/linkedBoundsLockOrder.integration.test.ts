import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Db } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { runMove } from '@/features/lifecycle/runner/runMove'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled, heldBeforeCommit } from '@/test/lockWait'
import {
  type LinkedFloorWorld,
  setupLinkedFloor,
  zoningClock,
} from '@/test/packs/xx/vocabulary/clockEventsBoundsWorld'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let floor: LinkedFloorWorld

async function staffMove(
  db: Db,
  ref: CaseRef,
  transitionKey: string,
  payload: Record<string, unknown>,
) {
  const row = await loadCaseRow(handle.db, ref)
  const on = payload.acted_on as CivilDate
  return await db.transaction((tx) =>
    runMove(
      tx,
      {
        case: ref,
        transitionKey,
        expectedRowVersion: row?.rowVersion ?? 0,
        payload,
        effectiveOn: on,
        decidedBy: { kind: 'person', userId: floor.world.staff.userId },
        recordedBy: floor.world.staff,
      },
      signal,
      at(on),
    ),
  )
}

beforeEach(async () => {
  handle = await makeTestDb()
  floor = await setupLinkedFloor(handle.db)
  expect(
    await staffMove(handle.db, floor.zoning, 'start_zoning_review', { acted_on: '2027-07-01' }),
  ).toMatchObject({ ok: true })
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a linked floor while the bounded case moves', () => {
  it('lets both moves complete and writes the floor once', async () => {
    const gate = heldBeforeCommit(handle.db)
    const zoningMove = staffMove(gate.db, floor.zoning, 'log_zoning_note', {
      acted_on: '2027-07-08',
    })
    await gate.written
    const wetlandsDecide = staffMove(handle.db, floor.wetlands, 'decide', {
      acted_on: '2027-07-08',
      outcome: 'approved',
    })
    const waited = await blockedOrSettled(handle.db, wetlandsDecide)
    gate.commit()
    expect(waited).toBe('blocked')
    expect(await zoningMove).toMatchObject({ ok: true })
    expect(await wetlandsDecide).toMatchObject({ ok: true })
    expect(await zoningClock(handle.db, floor.zoning)).toEqual({
      currentDue: '2027-08-12',
      adjustments: [['statutory_floor', 7]],
    })
  })
})
