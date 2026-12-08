import { and, eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { auditLog, clocks, noticeItems } from '@/db/schema'
import { boardSettingsDefault } from '@/features/boards/boardSettingsSchema'
import { activeBoards } from '@/features/boards/townBoards'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { recordDetermination } from '@/features/determinations/record'
import { type NoticeStatusItem, noticeStatus } from '@/features/notices/noticeStatus'
import { recordProof } from '@/features/notices/proofs'
import { prepareReceiptNotices } from '@/features/notices/receiptNotices'
import { setActivePackForTest } from '@/features/packs/registry'
import { type BoardWorld, setupBoardWorld, submitBoardApplication } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  issueListWithRecipients,
  METHOD_FOR_CHANNEL,
  proofDocument,
  recipient,
} from '@/test/noticeFixtures'
import {
  XX_RECEIPT_DETERMINATION_KEY,
  XX_RECEIPT_LEAD_CASES_POSTING,
} from '@/test/packs/xx/receiptLeadCases'
import { XX_PB_SUBDIVISION_KEY, XX_RECEIPT_LEAD_KEY } from '@/test/packs/xx/variants'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const pack = XX_RECEIPT_LEAD_CASES_POSTING
let handle: TestDb
let world: BoardWorld

beforeAll(() => {
  setActivePackForTest(pack)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, { pack, classificationKey: XX_PB_SUBDIVISION_KEY })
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

async function record(applicationId: string, answer: string) {
  const recorded = await recordDetermination(
    handle.db,
    world.staff,
    { applicationId, key: XX_RECEIPT_DETERMINATION_KEY, answer, reason: '', supplierKey: null },
    signal,
  )
  expect(recorded.ok).toBe(true)
}

async function preparedChecklist(answer: string) {
  const id = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-03-02')
  await record(id, answer)
  await issueListWithRecipients(handle.db, world, id, [recipient(1), recipient(2)])
  const prepared = await prepareReceiptNotices(
    handle.db,
    world.staff,
    { applicationId: id },
    signal,
  )
  if (!prepared.ok) throw new Error(JSON.stringify(prepared.error))
  return { id, setId: prepared.value.noticeSetId }
}

async function items(setId: string) {
  const rows = await handle.db.select().from(noticeItems).where(eq(noticeItems.setId, setId))
  return rows
    .map((r) => [r.source, r.channel, r.recipientName ?? '', r.dueOn])
    .sort((a, b) => a.join('|').localeCompare(b.join('|')))
}

async function dues(setId: string) {
  return [...new Set((await items(setId)).map((i) => i[3]))]
}

async function leadClocks(applicationId: string) {
  const rows = await handle.db
    .select({ status: clocks.status, currentDue: clocks.currentDue, metOn: clocks.metOn })
    .from(clocks)
    .where(and(clocksOfApplication(applicationId), eq(clocks.ruleKey, XX_RECEIPT_LEAD_KEY)))
  return rows.map((r) => [r.status, r.currentDue, r.metOn ?? 'none']).sort()
}

async function prove(
  applicationId: string,
  setId: string,
  pick: (item: NoticeStatusItem) => boolean,
  on: string,
) {
  const chosen = (await noticeStatus(handle.db, setId, signal)).items.filter(pick)
  for (const channel of new Set(chosen.map((i) => i.channel))) {
    const proved = await recordProof(
      handle.db,
      world.staff,
      {
        itemIds: chosen.filter((i) => i.channel === channel).map((i) => i.itemId),
        method: METHOD_FOR_CHANNEL[channel] ?? 'posting',
        reference: null,
        effectiveOn: on as CivilDate,
        documentId: await proofDocument(handle.db, world, applicationId),
      },
      signal,
      new Date(`${on}T16:00:00Z`),
    )
    expect(proved.ok).toBe(true)
  }
}

async function itemMoves() {
  const rows = await handle.db
    .select({ action: auditLog.action, after: auditLog.after })
    .from(auditLog)
    .where(eq(auditLog.entityType, 'notice_items'))
  return rows.map((r) => [r.action, JSON.stringify(r.after)])
}

describe('a determination answer corrected after the receipt checklist is prepared', () => {
  it('moves the unproved items and town postings to the new due date and keeps proved ones', async () => {
    const { id, setId } = await preparedChecklist('outside')
    await prove(id, setId, (i) => i.recipientName === 'Recipient 1', '2027-03-05')
    await record(id, 'inside')
    expect(await items(setId)).toEqual([
      ['pack_rule', 'public_posting', '', '2027-03-16'],
      ['pack_rule', 'verified_mail', 'Recipient 1', '2027-03-09'],
      ['pack_rule', 'verified_mail', 'Recipient 2', '2027-03-16'],
      ['town_setting', 'bulletin_board', 'Vellmora Town Hall', '2027-03-16'],
      ['town_setting', 'website', 'https://vellmora.example/notices', '2027-03-16'],
    ])
    const moves = await itemMoves()
    expect(moves).toHaveLength(4)
    for (const [action, after] of moves) {
      expect(action).toBe('subject_due.determination_answer')
      expect(JSON.parse(after ?? '{}')).toMatchObject({
        due: '2027-03-16',
        determinationKey: XX_RECEIPT_DETERMINATION_KEY,
        answer: 'inside',
      })
    }
    await prove(id, setId, (i) => i.proof === null, '2027-03-16')
    const status = await noticeStatus(handle.db, setId, signal)
    expect(status.items.map((i) => i.state)).toEqual(status.items.map(() => 'proved_on_time'))
    expect(await leadClocks(id)).toEqual([
      ['met', '2027-03-16', '2027-03-16'],
      ['superseded', '2027-03-09', 'none'],
    ])
  })

  it('moves the unproved items to an earlier date when the corrected answer shortens the lead', async () => {
    const { id, setId } = await preparedChecklist('inside')
    expect(await dues(setId)).toEqual(['2027-03-16'])
    await record(id, 'outside')
    expect(await dues(setId)).toEqual(['2027-03-09'])
    expect(await leadClocks(id)).toEqual([
      ['running', '2027-03-09', 'none'],
      ['superseded', '2027-03-09', 'none'],
      ['superseded', '2027-03-16', 'none'],
    ])
  })
})
