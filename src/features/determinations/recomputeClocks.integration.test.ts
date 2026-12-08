import { and, eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { auditLog, clocks, noticeItems } from '@/db/schema'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { recordDetermination } from '@/features/determinations/record'
import { prepareReceiptNotices } from '@/features/notices/receiptNotices'
import { setActivePackForTest } from '@/features/packs/registry'
import { type BoardWorld, setupBoardWorld, submitBoardApplication } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { issueListWithRecipients, proveEverything, recipient } from '@/test/noticeFixtures'
import {
  XX_RECEIPT_DETERMINATION_KEY,
  XX_RECEIPT_LEAD_CASES,
} from '@/test/packs/xx/receiptLeadCases'
import { XX_PB_SUBDIVISION_KEY, XX_RECEIPT_LEAD_KEY } from '@/test/packs/xx/variants'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let world: BoardWorld

beforeAll(() => {
  setActivePackForTest(XX_RECEIPT_LEAD_CASES)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, {
    pack: XX_RECEIPT_LEAD_CASES,
    classificationKey: XX_PB_SUBDIVISION_KEY,
  })
})
afterEach(async () => {
  await handle.drop()
})

async function leadClocks(applicationId: string) {
  const rows = await handle.db
    .select()
    .from(clocks)
    .where(and(clocksOfApplication(applicationId), eq(clocks.ruleKey, XX_RECEIPT_LEAD_KEY)))
  return rows.map((c) => [c.status, c.lengthValue, c.currentDue])
}

async function record(applicationId: string, answer: string) {
  const recorded = await recordDetermination(
    handle.db,
    world.staff,
    { applicationId, key: XX_RECEIPT_DETERMINATION_KEY, answer, reason: '', supplierKey: null },
    signal,
  )
  expect(recorded.ok).toBe(true)
}

describe('a receipt notice clock whose length depends on a determination', () => {
  it('takes the length the recorded answer selects, and agrees with the checklist', async () => {
    const id = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-03-02')
    expect(await leadClocks(id)).toEqual([['running', 7, '2027-03-09']])
    await record(id, 'inside')
    expect((await leadClocks(id)).sort()).toEqual([
      ['running', 14, '2027-03-16'],
      ['superseded', 7, '2027-03-09'],
    ])
    await issueListWithRecipients(handle.db, world, id, [recipient(1)])
    const prepared = await prepareReceiptNotices(
      handle.db,
      world.staff,
      { applicationId: id },
      signal,
    )
    if (!prepared.ok) throw new Error(JSON.stringify(prepared.error))
    const setId = prepared.value.noticeSetId
    const dues = await handle.db
      .select({ dueOn: noticeItems.dueOn })
      .from(noticeItems)
      .where(eq(noticeItems.setId, setId))
    expect(dues.map((d) => d.dueOn)).toEqual(['2027-03-16'])
    await proveEverything(
      handle.db,
      world,
      id,
      setId,
      '2027-03-15' as CivilDate,
      new Date('2027-03-15T16:00:00Z'),
    )
    expect((await leadClocks(id)).sort()).toEqual([
      ['met', 14, '2027-03-16'],
      ['superseded', 7, '2027-03-09'],
    ])
    await proveEverything(
      handle.db,
      world,
      id,
      setId,
      '2027-03-17' as CivilDate,
      new Date('2027-03-17T16:00:00Z'),
    )
    expect((await leadClocks(id)).sort()).toEqual([
      ['running', 14, '2027-03-16'],
      ['superseded', 7, '2027-03-09'],
    ])
  })

  it('keeps the clock when the answer selects the length it already has', async () => {
    const id = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-03-02')
    await record(id, 'outside')
    expect(await leadClocks(id)).toEqual([['running', 7, '2027-03-09']])
    const audits = await handle.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'determination.record'), eq(auditLog.entityId, id)))
    expect(audits).toHaveLength(1)
  })
})
