import { and, eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { clocks, noticeItems } from '@/db/schema'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { prepareReceiptNotices } from '@/features/notices/receiptNotices'
import { addOneOffClosure } from '@/features/officeClosures/changeClosures'
import { setActivePackForTest } from '@/features/packs/registry'
import { type BoardWorld, setupBoardWorld, submitBoardApplication } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { issueListWithRecipients, proveEverything, recipient } from '@/test/noticeFixtures'
import { XX_TWO_VERSION_RECEIPT } from '@/test/packs/xx/receiptVersions'
import {
  XX_PB_SUBDIVISION_KEY,
  XX_RECEIPT_LEAD_KEY,
  XX_SECOND_RECEIPT_LEAD_KEY,
} from '@/test/packs/xx/variants'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: BoardWorld

beforeAll(() => {
  setActivePackForTest(XX_TWO_VERSION_RECEIPT)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, {
    pack: XX_TWO_VERSION_RECEIPT,
    classificationKey: XX_PB_SUBDIVISION_KEY,
  })
})
afterEach(async () => {
  await handle.drop()
})

async function preparedV2Set() {
  const id = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-03-02')
  await issueListWithRecipients(handle.db, world, id, [
    recipient(1),
    recipient(2, ['municipal_clerk']),
  ])
  const prepared = await prepareReceiptNotices(
    handle.db,
    world.staff,
    { applicationId: id },
    signal,
  )
  if (!prepared.ok) throw new Error(JSON.stringify(prepared.error))
  return { id, setId: prepared.value.noticeSetId }
}

async function itemsOf(setId: string) {
  return (await handle.db.select().from(noticeItems).where(eq(noticeItems.setId, setId))).map(
    (i) => [i.requirementVersion, i.dueOn],
  )
}

async function leadStatuses(applicationId: string) {
  const rows = await handle.db
    .select({ ruleKey: clocks.ruleKey, status: clocks.status, currentDue: clocks.currentDue })
    .from(clocks)
    .where(and(clocksOfApplication(applicationId)))
  return Object.fromEntries(
    rows
      .filter((r) => r.ruleKey === XX_RECEIPT_LEAD_KEY || r.ruleKey === XX_SECOND_RECEIPT_LEAD_KEY)
      .map((r) => [r.ruleKey, [r.status, r.currentDue]]),
  )
}

describe('a receipt notice requirement with two versions', () => {
  it('meets the lead clock of the version the checklist was prepared under', async () => {
    const { id, setId } = await preparedV2Set()
    expect(await itemsOf(setId)).toEqual([
      [2, '2027-03-09'],
      [2, '2027-03-09'],
    ])
    await proveEverything(
      handle.db,
      world,
      id,
      setId,
      d('2027-03-05'),
      new Date('2027-03-06T16:00:00Z'),
    )
    expect(await leadStatuses(id)).toEqual({
      [XX_RECEIPT_LEAD_KEY]: ['running', '2027-03-09'],
      [XX_SECOND_RECEIPT_LEAD_KEY]: ['met', '2027-03-09'],
    })
  })

  it('leaves the checklist dates alone when a closure moves only the other version lead', async () => {
    const { id, setId } = await preparedV2Set()
    const closed = await addOneOffClosure(
      handle.db,
      world.admin,
      { closedOn: d('2027-03-05'), reason: 'Snow' },
      signal,
      new Date('2027-03-03T12:00:00Z'),
    )
    expect(closed.ok).toBe(true)
    expect(await leadStatuses(id)).toEqual({
      [XX_RECEIPT_LEAD_KEY]: ['running', '2027-03-10'],
      [XX_SECOND_RECEIPT_LEAD_KEY]: ['running', '2027-03-09'],
    })
    expect(await itemsOf(setId)).toEqual([
      [2, '2027-03-09'],
      [2, '2027-03-09'],
    ])
  })
})
