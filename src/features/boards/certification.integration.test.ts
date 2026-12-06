import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  appealNodes,
  applications,
  caseTransitions,
  clocks,
  operationOfLawOutcomes,
  selectmenCertifications,
} from '@/db/schema'
import { shownOutcomeOf } from '@/features/applications/firedOutcomes'
import { summarizeApplications } from '@/features/applications/recordSource'
import { recordCompletenessVote, setAcceptanceMeeting } from '@/features/boards/acceptance'
import { BOARD_SETTINGS_DEFAULT } from '@/features/boards/boardSettings'
import { recordSelectmenCertification } from '@/features/boards/certification'
import { scheduleMeeting } from '@/features/boards/meetings'
import { boardPanelClocks } from '@/features/boards/panelClocks'
import { adjustClock } from '@/features/clocks/adjustClock'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import {
  BOARD_FIXTURE_NOW,
  type BoardWorld,
  boardIdSql,
  recordNoRegionalImpact,
  setupBoardWorld,
  submitBoardApplication,
} from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { issueFixtureList } from '@/test/listFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: BoardWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, { zbaMeetings: ['2027-04-15'] })
})
afterEach(async () => {
  await handle.drop()
})

async function meetingIdOn(date: string, board: 'planning_board' | 'zba' = 'planning_board') {
  const rows = await handle.db.query.boardMeetings.findMany({
    where: (m, { and, eq: equals }) =>
      and(equals(m.meetingDate, date), equals(m.boardId, boardIdSql(board))),
  })
  return rows[0]?.id ?? ''
}

async function deemedApprovalsOf(id: string) {
  return await handle.db
    .select({ key: caseTransitions.transitionKey })
    .from(caseTransitions)
    .where(
      and(eq(caseTransitions.caseId, id), eq(caseTransitions.transitionKey, 'deemed_approval')),
    )
}

async function filed(received: string) {
  const applicationId = await submitBoardApplication(handle.db, world, world.pbTypeKey, received)
  await recordNoRegionalImpact(handle.db, world, applicationId)
  await issueFixtureList(handle.db, world, applicationId, received)
  return applicationId
}

async function setMeeting(
  applicationId: string,
  date: string,
  board: 'planning_board' | 'zba' = 'planning_board',
) {
  return await setAcceptanceMeeting(
    handle.db,
    world.staff,
    { applicationId, meetingId: await meetingIdOn(date, board) },
    signal,
  )
}

async function accept(applicationId: string, meeting: string, votedOn = meeting) {
  return await recordCompletenessVote(
    handle.db,
    world.staff,
    {
      applicationId,
      meetingId: await meetingIdOn(meeting),
      votedOn: d(votedOn),
      outcome: 'accepted',
    },
    signal,
    BOARD_FIXTURE_NOW,
  )
}

describe('selectmen certification', () => {
  async function accepted() {
    const id = await filed('2027-03-24')
    await setMeeting(id, '2027-04-14')
    await accept(id, '2027-04-14')
    return id
  }

  it('certification before the decision clock is overdue is clock_not_overdue', async () => {
    const id = await accepted()
    const result = await recordSelectmenCertification(
      handle.db,
      world.staff,
      {
        applicationId: id,
        requestedOn: d('2027-06-18'),
        outcome: 'certified',
        decidedOn: d('2027-06-20'),
      },
      signal,
      BOARD_FIXTURE_NOW,
    )
    expect(result).toEqual({ ok: false, error: 'clock_not_overdue' })
  })

  it('certified moves the application to decided with substep certified_by_selectmen', async () => {
    const id = await accepted()
    const result = await recordSelectmenCertification(
      handle.db,
      world.staff,
      {
        applicationId: id,
        requestedOn: d('2027-06-19'),
        outcome: 'certified',
        decidedOn: d('2027-06-25'),
      },
      signal,
      BOARD_FIXTURE_NOW,
    )
    expect(result.ok).toBe(true)
    const [app] = await handle.db.select().from(applications).where(eq(applications.id, id))
    expect(app).toMatchObject({
      state: 'decided',
      substep: 'certified_by_selectmen',
      decidedOn: '2027-06-25',
    })
  })

  it('refused keeps the state', async () => {
    const id = await accepted()
    const result = await recordSelectmenCertification(
      handle.db,
      world.staff,
      { applicationId: id, requestedOn: d('2027-06-19'), outcome: 'refused' },
      signal,
      BOARD_FIXTURE_NOW,
    )
    expect(result.ok).toBe(true)
    const [app] = await handle.db.select().from(applications).where(eq(applications.id, id))
    expect(app?.state).toBe('under_review')
  })

  it('reviewer certification is forbidden', async () => {
    const id = await accepted()
    const result = await recordSelectmenCertification(
      handle.db,
      world.reviewer,
      { applicationId: id, requestedOn: d('2027-06-19'), outcome: 'refused' },
      signal,
      BOARD_FIXTURE_NOW,
    )
    expect(result).toEqual({ ok: false, error: 'forbidden' })
  })

  it('certified writes one fired outcome and no appeal node, and shows nothing', async () => {
    const id = await accepted()
    await recordSelectmenCertification(
      handle.db,
      world.staff,
      {
        applicationId: id,
        requestedOn: d('2027-06-19'),
        outcome: 'certified',
        decidedOn: d('2027-06-25'),
      },
      signal,
      BOARD_FIXTURE_NOW,
    )
    expect(
      await handle.db
        .select({ key: caseTransitions.transitionKey, on: caseTransitions.effectiveOn })
        .from(caseTransitions)
        .where(
          and(eq(caseTransitions.caseId, id), eq(caseTransitions.transitionKey, 'deemed_approval')),
        ),
    ).toEqual([{ key: 'deemed_approval', on: '2027-06-25' }])
    expect(
      await handle.db.select().from(appealNodes).where(eq(appealNodes.applicationId, id)),
    ).toEqual([])
    expect(await shownOutcomeOf(handle.db, id)).toBeNull()
  })

  it('refused records the request and fires nothing', async () => {
    const id = await accepted()
    await recordSelectmenCertification(
      handle.db,
      world.staff,
      { applicationId: id, requestedOn: d('2027-06-19'), outcome: 'refused' },
      signal,
      BOARD_FIXTURE_NOW,
    )
    expect((await handle.db.select().from(selectmenCertifications)).map((r) => r.outcome)).toEqual([
      'refused',
    ])
    expect(await handle.db.select().from(operationOfLawOutcomes)).toEqual([])
    expect(await deemedApprovalsOf(id)).toEqual([])
  })

  it('pending records the request and fires nothing', async () => {
    const id = await accepted()
    await recordSelectmenCertification(
      handle.db,
      world.staff,
      { applicationId: id, requestedOn: d('2027-06-19'), outcome: 'pending' },
      signal,
      BOARD_FIXTURE_NOW,
    )
    expect((await handle.db.select().from(selectmenCertifications)).map((r) => r.outcome)).toEqual([
      'pending',
    ])
    expect(await handle.db.select().from(operationOfLawOutcomes)).toEqual([])
    expect(await deemedApprovalsOf(id)).toEqual([])
  })

  it('a variance application offers no request', async () => {
    const id = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-03-24')
    expect((await boardPanelClocks(handle.db, id)).decisionOpen).toBe(false)
  })

  it('the board panel offers the request on the site plan application', async () => {
    expect((await boardPanelClocks(handle.db, await accepted())).decisionOpen).toBe(true)
  })

  it('keeps the planning board decision consequence text', () => {
    const rule = ruleByKey(loadPack(), 'nh.pb.decision', 1)
    expect(rule.kind === 'clock' && rule.consequence.text).toBe(
      "If the board does not act in time, the selectmen certify approval on the application; if they fail to, the superior court may order approval on the applicant's petition (RSA 676:4 I(c)).",
    )
  })
})
