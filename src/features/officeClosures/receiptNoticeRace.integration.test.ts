import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { officeClosures } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { addOneOffClosure, type ClosureMoves } from '@/features/officeClosures/changeClosures'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled } from '@/test/lockWait'
import { XX_RECEIPT_NOTICES } from '@/test/packs/xx/variants'
import { pausedAfterFirstRead } from '@/test/pausedRead'
import {
  preparedReceiptSet,
  receiptItemDues,
  receiptNoticeApplication,
} from '@/test/receiptNoticeWorld'
import type { CivilDate } from '@/types/civilDate'
import type { Result } from '@/types/result'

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
