import { eq } from 'drizzle-orm'
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import { hearings } from '@/db/schema'
import { scheduleHearing } from '@/features/hearings/hearings'
import { setActivePackForTest } from '@/features/packs/registry'
import { boardIdSql, setupBoardWorld, submitBoardApplication } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { issueListWithRecipients, recipient } from '@/test/noticeFixtures'
import { XX_PACK } from '@/test/packs/xx'
import { XX_OPTIONAL_HEARING, XX_PB_SUBDIVISION_KEY } from '@/test/packs/xx/variants'
import { err } from '@/types/result'

const signal = new AbortController().signal
let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  await handle.drop()
})
afterAll(() => {
  setActivePackForTest(null)
})

async function firstMeetingId(board: 'planning' | 'appeals', date: string): Promise<string> {
  const rows = await handle.db.query.boardMeetings.findMany({
    where: (m, { and, eq }) => and(eq(m.meetingDate, date), eq(m.boardId, boardIdSql(board))),
  })
  return rows[0]?.id ?? ''
}

describe('board workflow on the fictional board keys', () => {
  it('takes a land board application through the acceptance vote before any hearing', async () => {
    setActivePackForTest(XX_OPTIONAL_HEARING)
    const world = await setupBoardWorld(handle.db, {
      pack: XX_OPTIONAL_HEARING,
      classificationKey: XX_PB_SUBDIVISION_KEY,
      pbMeetings: ['2027-04-15'],
    })
    const applicationId = await submitBoardApplication(
      handle.db,
      world,
      world.zbaTypeKey,
      '2027-03-24',
    )
    await issueListWithRecipients(handle.db, world, applicationId, [recipient(1), recipient(2)])
    const meetingId = await firstMeetingId('planning', '2027-04-15')
    expect(
      await scheduleHearing(
        handle.db,
        world.staff,
        { applicationId, meetingId, kind: 'public_hearing' },
        signal,
      ),
    ).toEqual(err('invalid_state'))
  })

  it('opens a review panel hearing in one step', async () => {
    setActivePackForTest(XX_PACK)
    const world = await setupBoardWorld(handle.db, {
      pack: XX_PACK,
      classificationKey: 'xx.board_variance',
      zbaMeetings: ['2027-04-15'],
    })
    const applicationId = await submitBoardApplication(
      handle.db,
      world,
      world.zbaTypeKey,
      '2027-03-24',
    )
    await issueListWithRecipients(handle.db, world, applicationId, [recipient(1), recipient(2)])
    const meetingId = await firstMeetingId('appeals', '2027-04-15')
    const scheduled = await scheduleHearing(
      handle.db,
      world.staff,
      { applicationId, meetingId, kind: 'public_hearing' },
      signal,
    )
    expect(scheduled.ok).toBe(true)
    const stored = await handle.db
      .select()
      .from(hearings)
      .where(eq(hearings.applicationId, applicationId))
    expect(stored).toMatchObject([{ status: 'scheduled', kind: 'public_hearing', meetingId }])
  })
})
