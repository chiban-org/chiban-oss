import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks, noticeItems, officeClosures } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { addOneOffClosure, type ClosureMoves } from '@/features/officeClosures/changeClosures'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled } from '@/test/lockWait'
import { proveEverything } from '@/test/noticeFixtures'
import { XX_RECEIPT_LEAD_KEY, XX_RECEIPT_NOTICES } from '@/test/packs/xx/variants'
import { pausedAfterFirstRead } from '@/test/pausedRead'
import {
  preparedReceiptSet,
  receiptItemDues,
  receiptNoticeApplication,
} from '@/test/receiptNoticeWorld'
import type { CivilDate } from '@/types/civilDate'
import { ok, type Result } from '@/types/result'

const signal = new AbortController().signal
let handle: TestDb

beforeEach(async () => {
  setActivePackForTest(XX_RECEIPT_NOTICES)
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function closeMarch9(admin: Actor): Promise<Result<ClosureMoves, unknown>> {
  return addOneOffClosure(
    handle.db,
    admin,
    { closedOn: '2027-03-09' as CivilDate, reason: 'Snow' },
    signal,
    new Date('2027-03-05T12:00:00Z'),
  )
}

describe('receipt notices prepared while a closure is being added', () => {
  it('waits for the preparation and moves the new items with their lead clock', async () => {
    const app = await receiptNoticeApplication(handle.db)
    let closure: Promise<Result<ClosureMoves, unknown>> = Promise.resolve({
      ok: false,
      error: 'not started',
    })
    let waited = ''
    const paused = pausedAfterFirstRead(handle.db, officeClosures, async () => {
      closure = closeMarch9(app.world.admin)
      waited = await blockedOrSettled(handle.db, closure)
    })
    const setId = await preparedReceiptSet(paused, app)
    expect((await closure).ok).toBe(true)
    expect(await receiptItemDues(handle.db, setId)).toEqual([
      '2027-03-10',
      '2027-03-10',
      '2027-03-10',
    ])
    expect(waited).toBe('blocked')
  })
})

describe('the last on-time receipt proof recorded while a closure is being added', () => {
  it('finishes before the closure starts, so neither side deadlocks', async () => {
    const app = await receiptNoticeApplication(handle.db)
    const setId = await preparedReceiptSet(handle.db, app)
    let closure: Promise<Result<ClosureMoves, unknown>> = Promise.resolve({
      ok: false,
      error: 'not started',
    })
    const paused = pausedAfterFirstRead(handle.db, noticeItems, async () => {
      closure = closeMarch9(app.world.admin)
      await blockedOrSettled(handle.db, closure)
    })
    const proved = proveEverything(
      handle.db,
      app.world,
      app.applicationId,
      setId,
      '2027-03-09' as CivilDate,
      new Date('2027-03-09T16:00:00Z'),
      paused,
    )
    const [proof, closed] = await Promise.allSettled([proved, proved.then(() => closure)])
    expect(proof.status).toBe('fulfilled')
    expect(closed).toEqual({
      status: 'fulfilled',
      value: ok({ movedClocks: 0, movedDeadlines: 0 }),
    })
    const [lead] = await handle.db
      .select()
      .from(clocks)
      .where(and(clocksOfApplication(app.applicationId), eq(clocks.ruleKey, XX_RECEIPT_LEAD_KEY)))
    expect(lead).toMatchObject({ status: 'met', metOn: '2027-03-09', currentDue: '2027-03-09' })
  })
})
