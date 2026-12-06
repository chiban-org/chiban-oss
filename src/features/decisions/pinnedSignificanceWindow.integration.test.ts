import { and, eq, inArray } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { boardIdOf, boardTypeBody } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_SITE_PLAN_KEY } from '@/test/packs/xx/intakeLifecycles'
import {
  XX_PINNED_SIGNIFICANCE,
  XX_SP_ORDINARY_COURT,
  XX_SP_SIGNIFICANT_COURT,
} from '@/test/packs/xx/pinnedSignificance'
import { postAction } from '@/test/panelForm'

const TYPE = 'SP'
const VOTES = ['Avery Stone: for', 'Robin Vale: for', 'Drew Hale: against'].join('\n')
let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_PINNED_SIGNIFICANCE)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    TYPE,
    boardTypeBody(XX_SITE_PLAN_KEY, TYPE, TYPE, {}, XX_PINNED_SIGNIFICANCE),
  )
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function landBoardMeeting(date: string): Promise<string> {
  const boardId = await boardIdOf(handle.db, 'land_board')
  const rows = await handle.db.query.boardMeetings.findMany({
    where: (m, { and: both, eq: equals }) =>
      both(equals(m.meetingDate, date), equals(m.boardId, boardId)),
  })
  return rows[0]?.id ?? ''
}

describe('a significant board decision on a pinned case', () => {
  it('starts only the window for a significant decision', async () => {
    const { applicationId } = await makeApplication(
      handle.db,
      world,
      { state: 'under_review', receivedDate: '2027-03-02', completedDate: '2027-03-24' },
      at('2027-03-02'),
      TYPE,
    )
    const { recordDecisionWithoutHearingAction } = await import(
      '@/app/(staff)/staff/boards/hearings/decisionActions'
    )
    const sent = await postAction(
      handle.db,
      world.staff,
      recordDecisionWithoutHearingAction,
      {
        applicationId,
        meetingId: await landBoardMeeting('2027-04-14'),
        votedOn: '2027-04-14',
        outcome: 'approved',
        motion: 'Move to approve.',
        votes: VOTES,
        findings: 'The proposal meets each criterion of the ordinance.',
        significant: 'yes',
      },
      at('2027-04-14'),
    )
    expect(sent).toMatchObject({ ok: true })
    const started = await handle.db
      .select({ ruleKey: clocks.ruleKey })
      .from(clocks)
      .where(
        and(
          eq(clocks.caseId, applicationId),
          inArray(clocks.ruleKey, [XX_SP_ORDINARY_COURT.key, XX_SP_SIGNIFICANT_COURT.key]),
        ),
      )
    expect(started).toEqual([{ ruleKey: XX_SP_SIGNIFICANT_COURT.key }])
  })
})
