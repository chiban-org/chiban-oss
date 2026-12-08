import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, clocks } from '@/db/schema'
import { recordCompletenessVote, setAcceptanceMeeting } from '@/features/boards/acceptance'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { scheduleHearing } from '@/features/hearings/hearings'
import {
  BOARD_FIXTURE_NOW,
  type BoardWorld,
  boardIdOf,
  recordNoRegionalImpact,
  scheduleMeetings,
  setupBoardWorld,
  submitBoardApplication,
} from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { issueFixtureList } from '@/test/listFixtures'
import { postAction } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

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

describe('zba submission', () => {
  it('zba submission received 2027-03-02 starts hearing due 2027-04-16 and decision due 2027-05-31', async () => {
    const id = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-03-02')
    const rows = await handle.db.select().from(clocks).where(clocksOfApplication(id))
    const due = Object.fromEntries(rows.map((c) => [c.ruleKey, c.currentDue]))
    expect(due['nh.zba.hearing']).toBe('2027-04-16')
    expect(due['nh.zba.decision']).toBe('2027-05-31')
    expect(due['nh.pb.completeness']).toBeUndefined()
  })

  it('a planning board submission starts the completeness clock and no zba clock', async () => {
    const id = await submitBoardApplication(handle.db, world, world.pbTypeKey, '2027-03-24')
    const rows = await handle.db.select().from(clocks).where(clocksOfApplication(id))
    expect(rows.map((c) => c.ruleKey)).toEqual(['nh.pb.completeness'])
  })
})

describe('zba acceptance', () => {
  async function zbaWithMeeting() {
    const id = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-03-02')
    await recordNoRegionalImpact(handle.db, world, id)
    await issueFixtureList(handle.db, world, id, '2027-03-02')
    await scheduleMeetings(handle.db, world.staff, 'zba', ['2027-04-07'])
    const zbaId = await boardIdOf(handle.db, 'zba')
    const meetings = await handle.db.query.boardMeetings.findMany()
    return { id, meetingId: meetings.find((m) => m.boardId === zbaId)?.id ?? '' }
  }

  it('accepting the application at its acceptance meeting marks the hearing deadline met', async () => {
    const { id, meetingId } = await zbaWithMeeting()
    await setAcceptanceMeeting(handle.db, world.staff, { applicationId: id, meetingId }, signal)
    const vote = await recordCompletenessVote(
      handle.db,
      world.staff,
      { applicationId: id, meetingId, votedOn: '2027-04-07' as CivilDate, outcome: 'accepted' },
      signal,
      BOARD_FIXTURE_NOW,
    )
    expect(vote.ok).toBe(true)
    const [app] = await handle.db.select().from(applications).where(eq(applications.id, id))
    expect(app?.state).toBe('under_review')
    const rows = await handle.db.select().from(clocks).where(clocksOfApplication(id))
    expect(rows.find((c) => c.ruleKey === 'nh.zba.hearing')).toMatchObject({
      status: 'met',
      metOn: '2027-04-07',
    })
    expect(rows.find((c) => c.ruleKey === 'nh.zba.decision')?.status).toBe('running')
    const hearing = await scheduleHearing(
      handle.db,
      world.staff,
      { applicationId: id, meetingId, kind: 'public_hearing' },
      signal,
      new Date('2027-04-07T16:00:00Z'),
    )
    expect(hearing.ok).toBe(true)
  })

  it('records the acceptance vote through the vote action, which the page offers no form for', async () => {
    const { id, meetingId } = await zbaWithMeeting()
    await setAcceptanceMeeting(handle.db, world.staff, { applicationId: id, meetingId }, signal)
    const { completenessVoteAction } = await import('@/app/(staff)/staff/boards/actions')
    const sent = await postAction(
      handle.db,
      world.staff,
      completenessVoteAction,
      { applicationId: id, meetingId, votedOn: '2027-04-07', outcome: 'accepted' },
      BOARD_FIXTURE_NOW,
    )
    expect(sent).toMatchObject({ ok: true })
    const [app] = await handle.db.select().from(applications).where(eq(applications.id, id))
    expect(app?.state).toBe('under_review')
    const rows = await handle.db.select().from(clocks).where(clocksOfApplication(id))
    expect(rows.find((c) => c.ruleKey === 'nh.zba.hearing')?.status).toBe('met')
  })

  it('opening the hearing leaves the hearing deadline running until the hearing is held', async () => {
    const { id, meetingId } = await zbaWithMeeting()
    const opened = await scheduleHearing(
      handle.db,
      world.staff,
      { applicationId: id, meetingId, kind: 'public_hearing' },
      signal,
      new Date('2027-04-07T16:00:00Z'),
    )
    expect(opened.ok).toBe(true)
    const rows = await handle.db.select().from(clocks).where(clocksOfApplication(id))
    expect(rows.find((c) => c.ruleKey === 'nh.zba.hearing')?.status).toBe('running')
    expect(rows.find((c) => c.ruleKey === 'nh.zba.decision')?.status).toBe('running')
  })
})
