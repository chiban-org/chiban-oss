import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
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

const TYPE = 'TS'
const VOTES = [
  'Avery Stone: for',
  'Robin Vale: for',
  'Morgan Reed: for',
  'Casey Lund: for',
  'Drew Hale: against',
].join('\n')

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

async function caseUnderReview(): Promise<CaseRef> {
  const made = await makeApplication(
    handle.db,
    world,
    { state: 'under_review', receivedDate: '2027-03-02', completedDate: '2027-03-24' },
    at('2027-03-02'),
    TYPE,
  )
  return { kind: 'application', id: made.applicationId }
}

async function landBoardMeeting(date: string): Promise<string> {
  const boardId = await boardIdOf(handle.db, 'land_board')
  const rows = await handle.db.query.boardMeetings.findMany({
    where: (m, { and, eq }) => and(eq(m.meetingDate, date), eq(m.boardId, boardId)),
  })
  return rows[0]?.id ?? ''
}

describe('a board decision recorded at a meeting', () => {
  it('names the board that met as the decider', async () => {
    const ref = await caseUnderReview()
    const { recordDecisionWithoutHearingAction } = await import(
      '@/app/(staff)/staff/boards/hearings/decisionActions'
    )
    const sent = await postAction(
      handle.db,
      world.staff,
      recordDecisionWithoutHearingAction,
      {
        applicationId: ref.id,
        meetingId: await landBoardMeeting('2027-04-14'),
        votedOn: '2027-04-14',
        outcome: 'approved',
        motion: 'Move to approve.',
        votes: VOTES,
        findings: 'The proposal meets each criterion of the ordinance.',
      },
      at('2027-04-14'),
    )
    expect(sent).toMatchObject({ ok: true })
    expect((await caseTransitionsFor(handle.db, ref)).at(-1)).toMatchObject({
      transitionKey: 'decide',
      decidedBy: { kind: 'body', boardId: await boardIdOf(handle.db, 'land_board') },
    })
  })
})
