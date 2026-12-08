import '@/test/panelForm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { boardMeetings } from '@/db/schema'
import { loadApplicationHearingsPanel } from '@/features/hearings/applicationPanel'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { bindingInForce } from '@/features/slots/caseBindings'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { boardIdOf, boardTypeBody } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { bindSlot } from '@/test/packSuite/fitCheckMoves'
import {
  XX_DECIDING_SLOT,
  XX_DENYING_SLOT,
  XX_SLOT_BOARD_DECISION,
  XX_SLOT_NO_MAJORITY,
  XX_SPLIT_SLOT_DECISION,
} from '@/test/packs/xx/slotBoardDecision'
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

async function setUp(pack: StatePack): Promise<void> {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, pack)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    TYPE,
    boardTypeBody(XX_TWO_BOARD_SITE_KEY, TYPE, TYPE, {}, pack),
  )
}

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

async function landBoardMeeting(date: string, kind = 'land_board'): Promise<string> {
  const boardId = await boardIdOf(handle.db, kind)
  const rows = await handle.db.query.boardMeetings.findMany({
    where: (m, { and, eq }) => and(eq(m.meetingDate, date), eq(m.boardId, boardId)),
  })
  return rows[0]?.id ?? ''
}

async function decideAtLandBoard(
  ref: CaseRef,
  vote: { outcome: string; votes: string; reasons?: string } = {
    outcome: 'approved',
    votes: VOTES,
  },
  boardKind = 'land_board',
) {
  const { recordDecisionWithoutHearingAction } = await import(
    '@/app/(staff)/staff/boards/hearings/decisionActions'
  )
  return await postAction(
    handle.db,
    world.staff,
    recordDecisionWithoutHearingAction,
    {
      applicationId: ref.id,
      meetingId: await landBoardMeeting('2027-04-14', boardKind),
      votedOn: '2027-04-14',
      outcome: vote.outcome,
      motion: 'Move to approve.',
      votes: vote.votes,
      findings: 'The proposal meets each criterion of the ordinance.',
      ...(vote.reasons === undefined ? {} : { reasons: vote.reasons }),
    },
    at('2027-04-14'),
  )
}

describe('a board decision by the board an authority slot is bound to', () => {
  beforeEach(() => setUp(XX_SLOT_BOARD_DECISION))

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

describe('a vote with no majority at the board an authority slot is bound to', () => {
  beforeEach(() => setUp(XX_SLOT_NO_MAJORITY))

  it('names the slot as the decider of the no-majority move', async () => {
    const ref = await caseUnderReview()
    expect(
      await bindSlot(handle.db, world, { [XX_DECIDING_SLOT]: 'land_board' }, '2027-03-10'),
    ).toEqual({ error: null })
    const split = ['Avery Stone: for', 'Robin Vale: for', 'Morgan Reed: for', 'Casey Lund: against']
    expect(
      await decideAtLandBoard(ref, { outcome: 'no_majority', votes: split.join('\n') }),
    ).toEqual({ ok: true, message: expect.any(String) })
    const binding = await bindingInForce(
      handle.db,
      ref,
      XX_DECIDING_SLOT,
      '2027-04-14' as CivilDate,
    )
    expect((await caseTransitionsFor(handle.db, ref)).at(-1)).toMatchObject({
      transitionKey: 'decide',
      outcome: 'no_majority',
      decidedBy: { kind: 'slot', slot: XX_DECIDING_SLOT, bindingId: binding?.id },
    })
  })
})

describe('a decision by a board that holds two slots', () => {
  beforeEach(() => setUp(XX_SPLIT_SLOT_DECISION))

  it('names the slot of the move that records the chosen outcome', async () => {
    const ref = await caseUnderReview()
    expect(
      await bindSlot(
        handle.db,
        world,
        { [XX_DECIDING_SLOT]: 'land_board', [XX_DENYING_SLOT]: 'land_board' },
        '2027-03-10',
      ),
    ).toEqual({ error: null })
    expect(
      await decideAtLandBoard(ref, {
        outcome: 'denied',
        votes: VOTES,
        reasons: 'The plan does not meet the setback.',
      }),
    ).toEqual({ ok: true, message: expect.any(String) })
    const binding = await bindingInForce(handle.db, ref, XX_DENYING_SLOT, '2027-04-14' as CivilDate)
    expect((await caseTransitionsFor(handle.db, ref)).at(-1)).toMatchObject({
      transitionKey: 'decide_denial',
      outcome: 'denied',
      decidedBy: { kind: 'slot', slot: XX_DENYING_SLOT, bindingId: binding?.id },
    })
  })
})

describe('a decision at the meeting of the board a slot is bound to, not the classification board', () => {
  const SPLIT = [
    'Avery Stone: for',
    'Robin Vale: for',
    'Morgan Reed: against',
    'Casey Lund: against',
  ]

  it.each([
    ['records an ordinary vote', XX_SLOT_BOARD_DECISION, { outcome: 'approved', votes: VOTES }],
    [
      'records a vote with no majority',
      XX_SLOT_NO_MAJORITY,
      { outcome: 'no_majority', votes: SPLIT.join('\n') },
    ],
  ] as const)('%s', async (_name, pack, vote) => {
    await setUp(pack)
    const ref = await caseUnderReview()
    expect(
      await bindSlot(handle.db, world, { [XX_DECIDING_SLOT]: 'review_panel' }, '2027-03-10'),
    ).toEqual({ error: null })
    await handle.db.insert(boardMeetings).values({
      boardId: await boardIdOf(handle.db, 'review_panel'),
      meetingDate: '2027-04-14',
      kind: 'regular',
      createdBy: world.admin.userId,
    })
    expect(await decideAtLandBoard(ref, vote, 'review_panel')).toEqual({
      ok: true,
      message: expect.any(String),
    })
    const binding = await bindingInForce(
      handle.db,
      ref,
      XX_DECIDING_SLOT,
      '2027-04-14' as CivilDate,
    )
    expect((await caseTransitionsFor(handle.db, ref)).at(-1)).toMatchObject({
      transitionKey: 'decide',
      outcome: vote.outcome,
      decidedBy: { kind: 'slot', slot: XX_DECIDING_SLOT, bindingId: binding?.id },
    })
  })
})

describe('the no-hearing decision form of a case whose slot is bound to another board', () => {
  beforeEach(() => setUp(XX_SLOT_BOARD_DECISION))

  it('offers the meetings of the bound board', async () => {
    const made = await makeApplication(
      handle.db,
      world,
      { state: 'under_review', receivedDate: '2026-03-02', completedDate: '2026-03-24' },
      at('2026-03-02'),
      TYPE,
    )
    expect(
      await bindSlot(handle.db, world, { [XX_DECIDING_SLOT]: 'review_panel' }, '2026-03-10'),
    ).toEqual({ error: null })
    const [meeting] = await handle.db
      .insert(boardMeetings)
      .values({
        boardId: await boardIdOf(handle.db, 'review_panel'),
        meetingDate: '2026-04-14',
        kind: 'regular',
        createdBy: world.admin.userId,
      })
      .returning({ id: boardMeetings.id })
    const panel = await loadApplicationHearingsPanel(
      handle.db,
      world.staff,
      made.applicationId,
      new AbortController().signal,
    )
    expect(panel?.noHearing?.meetings.map((m) => m.id)).toContain(meeting?.id)
  })
})
