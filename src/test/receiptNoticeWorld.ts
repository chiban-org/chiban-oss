import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { noticeItems } from '@/db/schema'
import { prepareReceiptNotices } from '@/features/notices/receiptNotices'
import { type BoardWorld, setupBoardWorld, submitBoardApplication } from '@/test/boardFixtures'
import { issueListWithRecipients, recipient } from '@/test/noticeFixtures'
import { XX_PB_SUBDIVISION_KEY, XX_RECEIPT_NOTICES } from '@/test/packs/xx/variants'

const signal = new AbortController().signal

export interface ReceiptNoticeApplication {
  world: BoardWorld
  applicationId: string
}

export async function receiptNoticeApplication(db: Db): Promise<ReceiptNoticeApplication> {
  const world = await setupBoardWorld(db, {
    pack: XX_RECEIPT_NOTICES,
    classificationKey: XX_PB_SUBDIVISION_KEY,
  })
  const applicationId = await submitBoardApplication(db, world, world.zbaTypeKey, '2027-03-02')
  await issueListWithRecipients(db, world, applicationId, [
    recipient(1),
    recipient(2),
    recipient(3, ['municipal_clerk']),
  ])
  return { world, applicationId }
}

export async function preparedReceiptSet(
  db: Db,
  { world, applicationId }: ReceiptNoticeApplication,
): Promise<string> {
  const prepared = await prepareReceiptNotices(db, world.staff, { applicationId }, signal)
  if (!prepared.ok) throw new AppError(ErrorIds.DB_INVARIANT, JSON.stringify(prepared.error))
  return prepared.value.noticeSetId
}

export async function receiptItemDues(db: Db, setId: string): Promise<string[]> {
  const rows = await db.select().from(noticeItems).where(eq(noticeItems.setId, setId))
  return rows.map((row) => row.dueOn)
}
