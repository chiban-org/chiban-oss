import { and, desc, eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { boardMeetings, hearings } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ActionResult } from '@/server/actionRunner'
import {
  type BoardWorld,
  boardIdSql,
  setupBoardWorld,
  submitBoardApplication,
} from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { issueListWithRecipients, recipient } from '@/test/noticeFixtures'
import { postAction, submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'
import { XX_COUNTED_PACK, XX_HEARD_WITH } from './otherCasesCount'

export const MEETINGS = ['2027-05-04', '2027-05-18', '2027-06-01', '2027-06-15', '2027-06-29']
export const at = (s: string) => new Date(`${s}T16:00:00Z`)
export const SCHEDULED_AT = at('2027-04-01')

export const cc = {} as { handle: TestDb; world: BoardWorld; heard: CaseRef; linked: CaseRef }

export const db = () => cc.handle.db

async function meetingOn(date: string): Promise<string> {
  const [row] = await db()
    .select({ id: boardMeetings.id })
    .from(boardMeetings)
    .where(and(eq(boardMeetings.meetingDate, date), eq(boardMeetings.boardId, boardIdSql('zba'))))
  if (row === undefined) throw new AppError(ErrorIds.DB_INVARIANT, `no meeting on ${date}`)
  return row.id
}

export async function scheduleOn(ref: CaseRef, date: string): Promise<ActionResult> {
  const { scheduleHearingAction } = await import('@/app/(staff)/staff/boards/hearings/actions')
  const entries = {
    applicationId: ref.id,
    meetingId: await meetingOn(date),
    kind: 'public_hearing',
  }
  return await postAction(db(), cc.world.staff, scheduleHearingAction, entries, SCHEDULED_AT)
}

export async function hearingCount(ref: CaseRef): Promise<number> {
  const rows = await db()
    .select({ id: hearings.id })
    .from(hearings)
    .where(eq(hearings.caseId, ref.id))
    .orderBy(desc(hearings.createdAt))
  return rows.length
}

export async function panelMove(ref: CaseRef, transitionKey: string, on = SCHEDULED_AT) {
  return await submitPanelForm(db(), cc.world.staff, ref, transitionKey, {}, on)
}

async function submitted(): Promise<CaseRef> {
  const id = await submitBoardApplication(db(), cc.world, cc.world.zbaTypeKey, '2027-03-02')
  await issueListWithRecipients(db(), cc.world, id, [recipient(1), recipient(2)])
  return { kind: 'application', id }
}

export function countedWorld() {
  beforeAll(() => {
    setActivePackForTest(XX_COUNTED_PACK)
  })
  afterAll(() => {
    setActivePackForTest(null)
  })
  beforeEach(async () => {
    cc.handle = await makeTestDb()
    cc.world = await setupBoardWorld(cc.handle.db, {
      zbaMeetings: MEETINGS,
      pack: XX_COUNTED_PACK,
      classificationKey: 'xx.board_variance',
    })
    cc.heard = await submitted()
    cc.linked = await submitted()
    await cc.handle.db.transaction(async (tx) => {
      await linkCases(tx, {
        linkKind: XX_HEARD_WITH,
        from: cc.heard,
        to: cc.linked,
        targetTransitionId: null,
        createdOn: '2027-03-02' as CivilDate,
      })
    })
  })
  afterEach(async () => {
    await cc.handle.drop()
  })
}
