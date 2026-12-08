import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { boardMeetings, caseHolds } from '@/db/schema'
import { liveDisclosure } from '@/features/disclosure/store'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  eventRows,
  type LifecycleWorld,
  move,
  openSiteReview,
  runClocksDaily,
  setupLifecycleWorld,
} from '@/test/lifecycleFixtures'
import { XX_SR_DECISION_KEY } from '@/test/packs/xx/lifecycleRules'
import {
  XX_AWAITING_BOARD,
  XX_DERIVED_RECEIPT,
  XX_RECEIVED_BY_BOARD,
} from '@/test/packs/xx/vocabulary/clockEventsDerived'
import { XX_DERIVED_RECEIPT_COMPLETION } from '@/test/packs/xx/vocabulary/clockEventsDerivedCompletion'

let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef

async function meeting(meetingDate: string, status: 'scheduled' | 'cancelled'): Promise<void> {
  await handle.db.insert(boardMeetings).values({
    boardId: world.landBoardId,
    meetingDate,
    kind: 'regular',
    status,
    createdBy: randomUUID(),
  })
}

async function receipts() {
  return (await eventRows(handle.db, ref)).filter(([key]) => key === XX_RECEIVED_BY_BOARD)
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupLifecycleWorld(handle.db, XX_DERIVED_RECEIPT_COMPLETION)
  ref = await openSiteReview(handle.db, world, '2027-01-04')
  await meeting('2027-01-12', 'cancelled')
  await meeting('2027-01-26', 'scheduled')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a derived receipt (Vellmora Permit Act 14)', () => {
  it('is appended by the daily job on the next regular meeting, once', async () => {
    expect(await runClocksDaily(handle.db, '2027-01-25')).toMatchObject({ ok: true })
    expect(await receipts()).toEqual([])
    expect(await liveDisclosure(handle.db, ref, 'rule')).toBeNull()
    expect(await runClocksDaily(handle.db, '2027-01-26')).toMatchObject({ ok: true })
    expect(await receipts()).toEqual([[XX_RECEIVED_BY_BOARD, '2027-01-26', 'derived']])
    const decision = (await clocksForCase(handle.db, ref)).filter(
      (c) => c.ruleKey === XX_SR_DECISION_KEY,
    )
    expect(decision.map((c) => [c.startDate, c.currentDue, c.status])).toEqual([
      ['2027-01-26', '2027-02-25', 'running'],
    ])
    expect(await liveDisclosure(handle.db, ref, 'rule')).toMatchObject({ disclosed: true })
    expect(await runClocksDaily(handle.db, '2027-01-27')).toMatchObject({ ok: true })
    expect(await receipts()).toHaveLength(1)
  })

  it('is appended by the next move on the case when the job has not run', async () => {
    expect(await move(handle.db, world, ref, 'take_up', {}, '2027-01-28')).toMatchObject({
      ok: true,
    })
    expect(await receipts()).toEqual([[XX_RECEIVED_BY_BOARD, '2027-01-26', 'derived']])
  })

  it('meets the clock a late receipt starts when the move that catches it up completes the work', async () => {
    expect(await move(handle.db, world, ref, 'take_up', {}, '2027-01-05')).toMatchObject({
      ok: true,
    })
    expect(await move(handle.db, world, ref, 'complete_review', {}, '2027-01-28')).toMatchObject({
      ok: true,
    })
    expect(await receipts()).toEqual([[XX_RECEIVED_BY_BOARD, '2027-01-26', 'derived']])
    const decision = (await clocksForCase(handle.db, ref)).filter(
      (c) => c.ruleKey === XX_SR_DECISION_KEY,
    )
    expect(decision.map((c) => [c.startDate, c.status, c.metOn])).toEqual([
      ['2027-01-26', 'met', '2027-01-28'],
    ])
  })

  it('releases a hold that ends on the derived event', async () => {
    expect(await move(handle.db, world, ref, 'await_board', {}, '2027-01-05')).toMatchObject({
      ok: true,
    })
    expect(await runClocksDaily(handle.db, '2027-01-26')).toMatchObject({ ok: true })
    const holds = await handle.db
      .select({ kind: caseHolds.holdKind, releasedOn: caseHolds.releasedOn })
      .from(caseHolds)
      .where(eq(caseHolds.caseId, ref.id))
    expect(holds).toEqual([{ kind: XX_AWAITING_BOARD, releasedOn: '2027-01-26' }])
  })
})
