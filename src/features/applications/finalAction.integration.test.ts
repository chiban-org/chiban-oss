import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, boardMeetings } from '@/db/schema'
import { decideStaffApplication } from '@/features/applications/staffDecision'
import { recordSelectmenCertification } from '@/features/boards/certification'
import { recordDecision } from '@/features/decisions/recordDecision'
import { scheduleHearing } from '@/features/hearings/hearings'
import { recordLegislativeAction } from '@/features/mapAmendments/recordLegislativeAction'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import { makeApplication } from '@/test/applicationFixtures'
import {
  boardIdSql,
  boardTypeBody,
  setupBoardWorld,
  submitBoardApplication,
} from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { FIXTURE_VOTES } from '@/test/hearingFixtures'
import {
  type MapAmendmentWorld,
  mandatoryKeysOf,
  setupMapAmendmentWorld,
} from '@/test/mapAmendmentFixtures'
import {
  at,
  clockRows,
  completedMapAmendment,
  heldCommissionHearing,
  landBoardMeeting,
  recommend,
  transmit,
} from '@/test/mapAmendmentSteps'
import { issueListWithRecipients, recipient } from '@/test/noticeFixtures'
import { makeTestStore } from '@/test/objectStore'
import { withFinalProbe, XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { XX_OPERATION_OF_LAW } from '@/test/packs/xx/operationOfLaw'
import { XX_PB_SUBDIVISION_KEY } from '@/test/packs/xx/variants'
import { signedOffReview } from '@/test/reviewFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const PROBE = 'xx.final.probe'
let handle: TestDb

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('final_action_taken under the map amendment variant', () => {
  let world: MapAmendmentWorld
  let store: ObjectStore

  beforeEach(async () => {
    setActivePackForTest(XX_MAP_AMENDMENT)
    handle = await makeTestDb()
    world = await setupMapAmendmentWorld(handle.db)
    store = (await makeTestStore()).store
    await saveAndPublish(
      handle.db,
      world.admin,
      'application_type',
      'SUB',
      boardTypeBody(XX_PB_SUBDIVISION_KEY, 'SUB', 'SUB', {}, XX_MAP_AMENDMENT),
    )
  })

  async function boardDecision(outcome: 'approved' | 'denied'): Promise<string> {
    const made = await makeApplication(
      handle.db,
      world,
      { state: 'under_review', receivedDate: '2027-03-02', completedDate: '2027-03-02' },
      new Date('2027-03-02T15:00:00Z'),
      'SUB',
    )
    const decided = await recordDecision(
      handle.db,
      world.staff,
      {
        applicationId: made.applicationId,
        hearingId: null,
        meetingId: await landBoardMeeting(handle.db, '2027-04-14'),
        votedOn: d('2027-04-14'),
        outcome,
        motion: 'Motion.',
        votes: FIXTURE_VOTES,
        findings: 'Findings.',
        reasonsForDisapproval: outcome === 'denied' ? 'The lots are too small.' : '',
      },
      signal,
      at('2027-04-15'),
    )
    if (!decided.ok) throw new Error(`decision: ${JSON.stringify(decided.error)}`)
    return made.applicationId
  }

  it('starts on a board approval at the vote date', async () => {
    const id = await boardDecision('approved')
    expect(await clockRows(handle.db, id, PROBE)).toMatchObject([{ startDate: '2027-04-14' }])
  })

  it('does not start on a board denial', async () => {
    const id = await boardDecision('denied')
    expect(await clockRows(handle.db, id, PROBE)).toEqual([])
  })

  it('starts on a staff decision at the decision date', async () => {
    const made = await makeApplication(
      handle.db,
      world,
      { state: 'under_review' },
      new Date('2027-03-02T15:00:00Z'),
      'BP',
    )
    await signedOffReview(handle.db, world, made.applicationId, signal)
    const [row] = await handle.db
      .select({ rowVersion: applications.rowVersion })
      .from(applications)
      .where(eq(applications.id, made.applicationId))
    const decided = await decideStaffApplication(
      handle.db,
      world.staff,
      {
        applicationId: made.applicationId,
        outcome: 'decided',
        reason: null,
        decidedOn: d('2027-04-02'),
        expectedRowVersion: row?.rowVersion ?? 1,
      },
      store,
      signal,
    )
    if (!decided.ok) throw new Error(`staff: ${JSON.stringify(decided.error)}`)
    expect(await clockRows(handle.db, made.applicationId, PROBE)).toMatchObject([
      { startDate: '2027-04-02' },
    ])
  })

  it('starts on a legislative action at the vote date', async () => {
    const app = await completedMapAmendment(handle.db, world)
    const { hearingId } = await heldCommissionHearing(handle.db, world, app)
    await recommend(handle.db, world, app, hearingId)
    await transmit(handle.db, world, app)
    const acted = await recordLegislativeAction(
      handle.db,
      world.staff,
      {
        applicationId: app,
        votedOn: d('2027-05-20'),
        result: 'adopted',
        path: 'adopted_recommendation',
        conditions: [],
        findings: '',
        planFinding: 'agrees_with_plan',
        votesYes: 5,
        votesNo: 2,
        bodySize: 7,
      },
      signal,
      at('2027-05-21'),
    )
    expect(acted.ok).toBe(true)
    expect(await clockRows(handle.db, app, PROBE)).toMatchObject([{ startDate: '2027-05-20' }])
  })
})

describe('final_action_taken on an NH-shaped certification', () => {
  it('starts on an NH-shaped certification at the certified date', async () => {
    const pack = withFinalProbe(XX_OPERATION_OF_LAW)
    setActivePackForTest(pack)
    handle = await makeTestDb()
    const world = await setupBoardWorld(handle.db, {
      zbaMeetings: ['2027-04-15'],
      pack,
      classificationKey: 'xx.board_variance',
      buildingType: {
        classification: 'xx.building_permit',
        bindings: mandatoryKeysOf(pack, 'xx.building_permit'),
      },
    })
    const applicationId = await submitBoardApplication(
      handle.db,
      world,
      world.zbaTypeKey,
      '2027-03-02',
    )
    await issueListWithRecipients(handle.db, world, applicationId, [recipient(1), recipient(2)])
    const [meeting] = await handle.db
      .select({ id: boardMeetings.id })
      .from(boardMeetings)
      .where(
        and(
          eq(boardMeetings.meetingDate, '2027-04-15'),
          eq(boardMeetings.boardId, boardIdSql('zba')),
        ),
      )
    const scheduled = await scheduleHearing(
      handle.db,
      world.staff,
      { applicationId, meetingId: meeting?.id ?? '', kind: 'public_hearing' },
      signal,
    )
    expect(scheduled.ok).toBe(true)
    const certified = await recordSelectmenCertification(
      handle.db,
      world.staff,
      {
        applicationId,
        requestedOn: d('2027-06-19'),
        outcome: 'certified',
        decidedOn: d('2027-06-19'),
      },
      signal,
    )
    expect(certified.ok).toBe(true)
    expect(await clockRows(handle.db, applicationId, PROBE)).toMatchObject([
      { startDate: '2027-06-19' },
    ])
  })
})
