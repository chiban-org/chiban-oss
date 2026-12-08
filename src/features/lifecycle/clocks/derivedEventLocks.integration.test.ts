import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { boardMeetings } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { runVocabularySweeps } from '@/features/lifecycle/vocabulary/sweeps'
import { setActivePackForTest } from '@/features/packs/registry'
import { closureLockFirst } from '@/test/caseLockRace'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  eventRows,
  type LifecycleWorld,
  openSiteReview,
  setupLifecycleWorld,
} from '@/test/lifecycleFixtures'
import {
  XX_DERIVED_RECEIPT,
  XX_RECEIVED_BY_BOARD,
} from '@/test/packs/xx/vocabulary/clockEventsDerived'
import type { CivilDate } from '@/types/civilDate'
import { ok } from '@/types/result'

const signal = new AbortController().signal
let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupLifecycleWorld(handle.db, XX_DERIVED_RECEIPT)
  ref = await openSiteReview(handle.db, world, '2027-01-04')
  await handle.db.insert(boardMeetings).values({
    boardId: world.landBoardId,
    meetingDate: '2027-01-26',
    kind: 'regular',
    createdBy: randomUUID(),
  })
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the derived event sweep and the closure lock', () => {
  it('waits for the closure lock before it takes the case row', async () => {
    const race = await closureLockFirst(handle.db, ref, async () =>
      ok(await runVocabularySweeps(handle.db, '2027-01-26' as CivilDate, signal)),
    )
    expect(race).toMatchObject({ waited: 'blocked', free: true })
    expect(race.result).toEqual(ok({ failures: [] }))
    const receipts = (await eventRows(handle.db, ref)).filter(
      ([key]) => key === XX_RECEIVED_BY_BOARD,
    )
    expect(receipts).toEqual([[XX_RECEIVED_BY_BOARD, '2027-01-26', 'derived']])
  })
})
