import '@/test/panelForm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { bindingInForce } from '@/features/slots/caseBindings'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { boardIdOf, boardTypeBody } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { bindSlot } from '@/test/packSuite/fitCheckMoves'
import { XX_DECIDING_SLOT, XX_SLOT_BOARD_DECISION } from '@/test/packs/xx/slotBoardDecision'
import { XX_TWO_BOARD_SITE_KEY } from '@/test/packs/xx/twoBoardDecision'
import { postAction } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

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
  world = await setupAppLifecycleWorld(handle.db, XX_SLOT_BOARD_DECISION)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    TYPE,
    boardTypeBody(XX_TWO_BOARD_SITE_KEY, TYPE, TYPE, {}, XX_SLOT_BOARD_DECISION),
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

async function decideAtLandBoard(ref: CaseRef) {
  const { recordDecisionWithoutHearingAction } = await import(
    '@/app/(staff)/staff/boards/hearings/decisionActions'
  )
  return await postAction(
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
}

describe('a board decision by the board an authority slot is bound to', () => {
  it('names the slot the meeting’s board holds as the decider', async () => {
    const ref = await caseUnderReview()
    expect(
      await bindSlot(handle.db, world, { [XX_DECIDING_SLOT]: 'land_board' }, '2027-03-10'),
    ).toEqual({ error: null })
    expect(await decideAtLandBoard(ref)).toEqual({ ok: true, message: expect.any(String) })
    const binding = await bindingInForce(
      handle.db,
      ref,
      XX_DECIDING_SLOT,
      '2027-04-14' as CivilDate,
    )
    expect((await caseTransitionsFor(handle.db, ref)).at(-1)).toMatchObject({
      transitionKey: 'decide',
      decidedBy: { kind: 'slot', slot: XX_DECIDING_SLOT, bindingId: binding?.id },
    })
  })

  it('refuses a board the slot is not bound to', async () => {
    const ref = await caseUnderReview()
    expect(
      await bindSlot(handle.db, world, { [XX_DECIDING_SLOT]: 'review_panel' }, '2027-03-10'),
    ).toEqual({ error: null })
    expect(await decideAtLandBoard(ref)).toMatchObject({ ok: false })
    expect(await caseTransitionsFor(handle.db, ref)).toEqual([])
  })
})
