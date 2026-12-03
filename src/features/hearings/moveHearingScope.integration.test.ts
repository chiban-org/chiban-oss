import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { acceptanceSchedules, hearings } from '@/db/schema'
import { scheduleHearing } from '@/features/hearings/hearings'
import { moveHearing } from '@/features/hearings/moveHearing'
import {
  type BoardWorld,
  boardIdSql,
  recordNoRegionalImpact,
  setupBoardWorld,
  submitBoardApplication,
} from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { issueListWithRecipients, recipient, recordDesProximity } from '@/test/noticeFixtures'

const signal = new AbortController().signal
let handle: TestDb
let world: BoardWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db)
})
afterEach(async () => {
  await handle.drop()
})

async function planningMeetingOn(date: string): Promise<string> {
  const rows = await handle.db.query.boardMeetings.findMany({
    where: (m, { and, eq: equals }) =>
      and(equals(m.meetingDate, date), equals(m.boardId, boardIdSql('planning_board'))),
  })
  return rows[0]?.id ?? ''
}

describe('moving a hearing outside a map amendment', () => {
  it('refuses to move a planning board submission-and-hearing meeting and leaves acceptance on the original meeting', async () => {
    const id = await submitBoardApplication(handle.db, world, world.pbTypeKey, '2027-03-24')
    await recordNoRegionalImpact(handle.db, world, id)
    await recordDesProximity(handle.db, world, id, 'not_within')
    await issueListWithRecipients(handle.db, world, id, [recipient(1), recipient(2)])
    const april14 = await planningMeetingOn('2027-04-14')
    const scheduled = await scheduleHearing(
      handle.db,
      world.staff,
      { applicationId: id, meetingId: april14, kind: 'submission_and_hearing' },
      signal,
    )
    if (!scheduled.ok) throw new Error(JSON.stringify(scheduled.error))
    const moved = await moveHearing(
      handle.db,
      world.staff,
      { hearingId: scheduled.value.hearingId, toMeetingId: await planningMeetingOn('2027-04-28') },
      signal,
    )
    expect(moved).toEqual({ ok: false, error: 'not_map_amendment' })
    const [hearing] = await handle.db
      .select()
      .from(hearings)
      .where(eq(hearings.id, scheduled.value.hearingId))
    expect(hearing?.meetingId).toBe(april14)
    const [acceptance] = await handle.db
      .select()
      .from(acceptanceSchedules)
      .where(eq(acceptanceSchedules.applicationId, id))
    expect(acceptance?.meetingId).toBe(april14)
  })
})
