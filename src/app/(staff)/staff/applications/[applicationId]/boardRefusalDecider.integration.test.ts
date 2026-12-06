import { afterAll, beforeAll, describe, expect, it } from 'vitest'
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

beforeAll(async () => {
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

afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the completeness vote refusing a board application', () => {
  it('attributes the refusal to the board that voted', async () => {
    const { applicationId } = await makeApplication(
      handle.db,
      world,
      { state: 'submitted', receivedDate: '2027-03-02' },
      at('2027-03-02'),
      TYPE,
    )
    const boardId = await boardIdOf(handle.db, 'land_board')
    const meetings = await handle.db.query.boardMeetings.findMany({
      where: (m, { and, eq: equals }) =>
        and(equals(m.meetingDate, '2027-03-24'), equals(m.boardId, boardId)),
    })
    const meetingId = meetings[0]?.id ?? ''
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
    const moves = await caseTransitionsFor(handle.db, { kind: 'application', id: applicationId })
    expect(moves.at(-1)).toMatchObject({
      transitionKey: 'refuse_at_intake',
      decidedBy: { kind: 'body', boardId },
      recordedBy: world.admin.userId,
    })
  })
})
