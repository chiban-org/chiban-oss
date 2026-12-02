import { and, eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { auditLog, noticeItems } from '@/db/schema'
import { boardSettingsDefault } from '@/features/boards/boardSettingsSchema'
import { activeBoards } from '@/features/boards/townBoards'
import { prepareReceiptNotices } from '@/features/notices/receiptNotices'
import { addOneOffClosure } from '@/features/officeClosures/changeClosures'
import { setActivePackForTest } from '@/features/packs/registry'
import { type BoardWorld, setupBoardWorld, submitBoardApplication } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { issueListWithRecipients, recipient } from '@/test/noticeFixtures'
import { XX_RECEIPT_POSTING } from '@/test/packs/xx/receiptPosting'
import { XX_PB_SUBDIVISION_KEY } from '@/test/packs/xx/variants'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let world: BoardWorld

beforeAll(() => {
  setActivePackForTest(XX_RECEIPT_POSTING)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, {
    pack: XX_RECEIPT_POSTING,
    classificationKey: XX_PB_SUBDIVISION_KEY,
  })
  const body = boardSettingsDefault(await activeBoards(handle.db))
  await saveAndPublish(handle.db, world.admin, 'board_settings', 'default', {
    ...body,
    boards: body.boards.map((entry) => ({
      ...entry,
      publicNotice: {
        ...entry.publicNotice,
        posting: true,
        bulletinBoards: ['Vellmora Town Hall'],
        websiteUrl: 'https://vellmora.example/notices',
      },
    })),
  })
})
afterEach(async () => {
  await handle.drop()
})

async function itemsOf(setId: string) {
  const rows = await handle.db.select().from(noticeItems).where(eq(noticeItems.setId, setId))
  return rows
    .map((r) => [r.source, r.channel, r.dueOn])
    .sort((a, b) => String(a).localeCompare(String(b)))
}

describe('a closure on the due day of a receipt posting', () => {
  it('moves the town postings that share the posting date with the pack posting', async () => {
    const id = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-03-02')
    await issueListWithRecipients(handle.db, world, id, [recipient(1)])
    const prepared = await prepareReceiptNotices(
      handle.db,
      world.staff,
      { applicationId: id },
      signal,
    )
    if (!prepared.ok) throw new Error(JSON.stringify(prepared.error))
    const setId = prepared.value.noticeSetId
    expect(await itemsOf(setId)).toEqual([
      ['pack_rule', 'public_posting', '2027-03-09'],
      ['pack_rule', 'verified_mail', '2027-03-09'],
      ['town_setting', 'bulletin_board', '2027-03-09'],
      ['town_setting', 'website', '2027-03-09'],
    ])
    const closed = await addOneOffClosure(
      handle.db,
      world.admin,
      { closedOn: '2027-03-09' as CivilDate, reason: 'Snow' },
      signal,
      new Date('2027-03-05T12:00:00Z'),
    )
    expect(closed.ok).toBe(true)
    expect(await itemsOf(setId)).toEqual([
      ['pack_rule', 'public_posting', '2027-03-10'],
      ['pack_rule', 'verified_mail', '2027-03-10'],
      ['town_setting', 'bulletin_board', '2027-03-10'],
      ['town_setting', 'website', '2027-03-10'],
    ])
    const moves = await handle.db
      .select()
      .from(auditLog)
      .where(
        and(
          eq(auditLog.action, 'subject_due.office_closure'),
          eq(auditLog.entityType, 'notice_items'),
        ),
      )
    expect(moves).toHaveLength(4)
  })
})
