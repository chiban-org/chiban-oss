import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { auditLog, clocks, noticeItems } from '@/db/schema'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { noticeStatus } from '@/features/notices/noticeStatus'
import { prepareReceiptNotices } from '@/features/notices/receiptNotices'
import { addOneOffClosure } from '@/features/officeClosures/changeClosures'
import { setActivePackForTest } from '@/features/packs/registry'
import { setupBoardWorld, submitBoardApplication } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { issueListWithRecipients, proveEverything, recipient } from '@/test/noticeFixtures'
import {
  XX_PB_SUBDIVISION_KEY,
  XX_RECEIPT_LEAD_KEY,
  XX_RECEIPT_NOTICES,
} from '@/test/packs/xx/variants'
import { preparedReceiptSet, receiptNoticeApplication } from '@/test/receiptNoticeWorld'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb

beforeEach(() => {
  setActivePackForTest(XX_RECEIPT_NOTICES)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a closure on the due day of a receipt notice lead clock', () => {
  it('moves the receipt notice item dues with the clock so proof on the moved day is on time', async () => {
    handle = await makeTestDb()
    const world = await setupBoardWorld(handle.db, {
      pack: XX_RECEIPT_NOTICES,
      classificationKey: XX_PB_SUBDIVISION_KEY,
    })
    const id = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-03-02')
    await issueListWithRecipients(handle.db, world, id, [
      recipient(1),
      recipient(2),
      recipient(3, ['municipal_clerk']),
    ])
    const prepared = await prepareReceiptNotices(
      handle.db,
      world.staff,
      { applicationId: id },
      signal,
    )
    if (!prepared.ok) throw new Error(JSON.stringify(prepared.error))
    const setId = prepared.value.noticeSetId
    const dues = async () =>
      (await handle.db.select().from(noticeItems).where(eq(noticeItems.setId, setId))).map(
        (i) => i.dueOn,
      )
    expect(await dues()).toEqual(['2027-03-09', '2027-03-09', '2027-03-09'])
    const closed = await addOneOffClosure(
      handle.db,
      world.admin,
      { closedOn: d('2027-03-09'), reason: 'Snow' },
      signal,
      new Date('2027-03-05T12:00:00Z'),
    )
    expect(closed.ok).toBe(true)
    expect(await dues()).toEqual(['2027-03-10', '2027-03-10', '2027-03-10'])
    const moves = await handle.db
      .select()
      .from(auditLog)
      .where(
        and(
          eq(auditLog.action, 'subject_due.office_closure'),
          eq(auditLog.entityType, 'notice_items'),
        ),
      )
    expect(moves).toHaveLength(3)
    await proveEverything(
      handle.db,
      world,
      id,
      setId,
      d('2027-03-10'),
      new Date('2027-04-10T16:00:00Z'),
    )
    const status = await noticeStatus(handle.db, setId, signal)
    expect(status.items.map((i) => i.state)).toEqual([
      'proved_on_time',
      'proved_on_time',
      'proved_on_time',
    ])
    expect(status.properlyNoticed).toBe(true)
    const [lead] = await handle.db
      .select()
      .from(clocks)
      .where(and(clocksOfApplication(id), eq(clocks.ruleKey, XX_RECEIPT_LEAD_KEY)))
    expect(lead).toMatchObject({ status: 'met', metOn: '2027-03-10' })
  })
})

describe('a retroactive closure that makes every late receipt proof on time', () => {
  it('marks the lead clock met on the last proof date', async () => {
    handle = await makeTestDb()
    const app = await receiptNoticeApplication(handle.db)
    const setId = await preparedReceiptSet(handle.db, app)
    await proveEverything(
      handle.db,
      app.world,
      app.applicationId,
      setId,
      d('2027-03-10'),
      new Date('2027-03-12T16:00:00Z'),
    )
    const lead = async () =>
      (
        await handle.db
          .select()
          .from(clocks)
          .where(
            and(clocksOfApplication(app.applicationId), eq(clocks.ruleKey, XX_RECEIPT_LEAD_KEY)),
          )
      )[0]
    expect((await lead())?.status).not.toBe('met')
    const closed = await addOneOffClosure(
      handle.db,
      app.world.admin,
      { closedOn: d('2027-03-09'), reason: 'Snow' },
      signal,
      new Date('2027-03-12T17:00:00Z'),
    )
    expect(closed.ok).toBe(true)
    expect((await noticeStatus(handle.db, setId, signal)).properlyNoticed).toBe(true)
    expect(await lead()).toMatchObject({ status: 'met', metOn: '2027-03-10' })
  })
})
