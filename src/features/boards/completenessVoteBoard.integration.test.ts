import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordCompletenessVote, setAcceptanceMeeting } from '@/features/boards/acceptance'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { boardIdOf, boardTypeBody } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_TWO_BOARD_SITE, XX_TWO_BOARD_SITE_KEY } from '@/test/packs/xx/twoBoardDecision'
import { postAction } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const TYPE = 'TS'
let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_TWO_BOARD_SITE)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    TYPE,
    boardTypeBody(XX_TWO_BOARD_SITE_KEY, TYPE, TYPE, {}, XX_TWO_BOARD_SITE),
  )
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function landBoardMeeting(date: string): Promise<string> {
  const boardId = await boardIdOf(handle.db, 'land_board')
  const rows = await handle.db.query.boardMeetings.findMany({
    where: (m, { and, eq }) => and(eq(m.meetingDate, date), eq(m.boardId, boardId)),
  })
  return rows[0]?.id ?? ''
}

describe('a completeness vote at a meeting on a lifecycle naming two boards', () => {
  it('names the board that met as the decider', async () => {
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
      { applicationId, meetingId, votedOn: '2027-03-24', outcome: 'accepted', reason: '' },
      at('2027-03-24'),
    )
    expect(sent).toEqual({ ok: true, message: expect.any(String) })
    expect(
      (await caseTransitionsFor(handle.db, { kind: 'application', id: applicationId })).at(-1),
    ).toMatchObject({
      transitionKey: 'accept',
      decidedBy: { kind: 'body', boardId: await boardIdOf(handle.db, 'land_board') },
    })
  })

  it('records a vote dated on the meeting when given the day it is entered', async () => {
    const { applicationId } = await makeApplication(
      handle.db,
      world,
      { state: 'submitted', receivedDate: '2027-03-02' },
      at('2027-03-02'),
      TYPE,
    )
    const meetingId = await landBoardMeeting('2027-03-24')
    await setAcceptanceMeeting(handle.db, world.staff, { applicationId, meetingId }, signal)
    const voted = await recordCompletenessVote(
      handle.db,
      world.admin,
      { applicationId, meetingId, votedOn: '2027-03-24' as CivilDate, outcome: 'accepted' },
      signal,
      at('2027-03-30'),
    )
    expect(voted).toEqual({ ok: true, value: undefined })
  })
})
