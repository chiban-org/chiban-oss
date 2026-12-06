import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import { setAcceptanceMeeting } from '@/features/boards/acceptance'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { boardIdOf, boardTypeBody } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_BOARD_REFUSAL_AT_VOTE } from '@/test/packs/xx/boardRefusalAtVote'
import { XX_SITE_PLAN_KEY } from '@/test/packs/xx/intakeLifecycles'
import { postAction } from '@/test/panelForm'

const signal = new AbortController().signal
const TYPE = 'SP'
let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_BOARD_REFUSAL_AT_VOTE)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    TYPE,
    boardTypeBody(XX_SITE_PLAN_KEY, TYPE, TYPE, {}, XX_BOARD_REFUSAL_AT_VOTE),
  )
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function landBoardMeeting(date: string): Promise<string> {
  const boardId = await boardIdOf(handle.db, 'land_board')
  const rows = await handle.db.query.boardMeetings.findMany({
    where: (m, { and, eq: equals }) => and(equals(m.meetingDate, date), equals(m.boardId, boardId)),
  })
  return rows[0]?.id ?? ''
}

describe('a board clerk recording the completeness vote on a pinned case', () => {
  it('records the board refusing the application', async () => {
    const { applicationId } = await makeApplication(
      handle.db,
      world,
      { state: 'submitted', receivedDate: '2027-03-02' },
      at('2027-03-02'),
      TYPE,
    )
    const meetingId = await landBoardMeeting('2027-03-24')
    await setAcceptanceMeeting(handle.db, world.staff, { applicationId, meetingId }, signal)
    const { completenessVoteAction } = await import('@/app/(staff)/staff/boards/actions')
    const sent = await postAction(
      handle.db,
      world.admin,
      completenessVoteAction,
      {
        applicationId,
        meetingId,
        votedOn: '2027-03-24',
        outcome: 'not_accepted',
        reason: 'The drainage report is missing.',
      },
      at('2027-03-24'),
    )
    expect(sent).toEqual({ ok: true, message: expect.any(String) })
    const [row] = await handle.db
      .select({ state: applications.state, closureReason: applications.closureReason })
      .from(applications)
      .where(eq(applications.id, applicationId))
    expect(row).toEqual({ state: 'denied', closureReason: 'not_accepted_incomplete' })
    expect(
      (await caseTransitionsFor(handle.db, { kind: 'application', id: applicationId })).at(-1),
    ).toMatchObject({ transitionKey: 'refuse_at_intake', recordedBy: world.admin.userId })
  })
})
