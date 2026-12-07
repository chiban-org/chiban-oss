import { and, eq, isNotNull } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, caseEvents, clocks } from '@/db/schema'
import { recordAdministrativeDecision } from '@/features/appeals/adminAppeals'
import { openAppeal } from '@/features/appeals/openAppeal'
import { projectFinality } from '@/features/appeals/projectFinality'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { startClocksFor } from '@/features/clocks/startClocks'
import { setActivePackForTest } from '@/features/packs/registry'
import { projectCaseOf } from '@/features/projects/projectCases'
import { at } from '@/test/applicationMoveWorld'
import {
  BOARD_FIXTURE_NOW,
  type BoardWorld,
  setupBoardWorld,
  submitBoardApplication,
} from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { addAgentParty } from '@/test/deliveryFixtures'
import {
  BOA_ADMIN_TYPE,
  BOA_MEETINGS,
  decidedBoa,
  publishBoardOfAppealsTypes,
} from '@/test/maineBoardOfAppealsFixtures'
import {
  acceptAtMeeting,
  decideSubdivision,
  publishSubdivisionType,
  receivedSitePlan,
} from '@/test/maineSubdivisionFixtures'
import { postAction } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'
import { issuedPermit } from './appeals.fixtures'
import { ME_PACK } from './index'

const signal = new AbortController().signal
const FINAL_ON = '2027-05-12'
const SITE_PLAN_WINDOW = 'me.appeal.board_court_final'
const VARIANCE_WINDOW = 'me.appeal.boa_court_after_planning_board'
let handle: TestDb
let world: BoardWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, { zbaMeetings: BOA_MEETINGS })
  setActivePackForTest(ME_PACK)
  await publishSubdivisionType(handle.db, world)
  await publishBoardOfAppealsTypes(handle.db, world)
  await addAgentParty(handle.db, world)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function approvedSitePlan() {
  const applicationId = await receivedSitePlan(handle.db, world)
  await acceptAtMeeting(handle.db, world, applicationId)
  const decided = await decideSubdivision(handle.db, world, applicationId, null)
  if (!decided.ok) throw new TypeError(`decision: ${JSON.stringify(decided.error)}`)
  return { applicationId, decisionId: decided.value.decisionId }
}

async function markLast(decisionId: string, approvedOn: string) {
  const { markLastApprovalAction } = await import(
    '@/app/(staff)/staff/boards/decisions/[decisionId]/finalApprovalActions'
  )
  return await postAction(
    handle.db,
    world.staff,
    markLastApprovalAction,
    { decisionId, approvedOn },
    BOARD_FIXTURE_NOW,
  )
}

async function startedOn(applicationId: string, ruleKey: string) {
  const rows = await handle.db
    .select({ startDate: clocks.startDate })
    .from(clocks)
    .where(and(clocksOfApplication(applicationId), eq(clocks.ruleKey, ruleKey)))
  return rows.map((r) => r.startDate)
}

async function deliveredEvents(applicationId: string) {
  return await handle.db
    .select()
    .from(caseEvents)
    .where(
      and(
        eq(caseEvents.caseKind, 'application'),
        eq(caseEvents.caseId, applicationId),
        isNotNull(caseEvents.deliveredFrom),
      ),
    )
}

describe('a Maine project whose site plan gets the last municipal approval', () => {
  it('delivers the final approval to approved members with its date and board', async () => {
    const variance = await decidedBoa(handle.db, world)
    const sitePlan = await approvedSitePlan()
    expect(await markLast(sitePlan.decisionId, FINAL_ON)).toMatchObject({ ok: true })
    expect(await projectCaseOf(handle.db, world.projectId)).not.toBeNull()
    expect(await startedOn(sitePlan.applicationId, SITE_PLAN_WINDOW)).toEqual([FINAL_ON])
    expect(await startedOn(variance.applicationId, VARIANCE_WINDOW)).toEqual([FINAL_ON])
    expect((await deliveredEvents(variance.applicationId)).map((e) => e.payload)).toEqual([
      { finalReviewBoard: 'planning_board' },
    ])
    expect(await projectFinality(handle.db, world.projectId, signal)).toEqual({
      finalOn: FINAL_ON,
      finalReviewBoard: 'planning_board',
    })
  })

  it('skips a member that is not approved', async () => {
    const variance = await decidedBoa(handle.db, world, { outcome: 'denied' })
    const sitePlan = await approvedSitePlan()
    expect(await markLast(sitePlan.decisionId, FINAL_ON)).toMatchObject({ ok: true })
    expect(await startedOn(variance.applicationId, VARIANCE_WINDOW)).toEqual([])
    expect(await deliveredEvents(variance.applicationId)).toEqual([])
  })

  it('gives a member approved later the original event and date', async () => {
    const sitePlan = await approvedSitePlan()
    expect(await markLast(sitePlan.decisionId, FINAL_ON)).toMatchObject({ ok: true })
    const variance = await decidedBoa(handle.db, world)
    expect(await startedOn(variance.applicationId, VARIANCE_WINDOW)).toEqual([FINAL_ON])
    expect(await deliveredEvents(variance.applicationId)).toEqual([
      expect.objectContaining({
        eventKey: 'project_final_approval',
        effectiveOn: FINAL_ON,
        source: 'link',
      }),
    ])
  })

  it('delivers once however often the member moves', async () => {
    const sitePlan = await approvedSitePlan()
    await markLast(sitePlan.decisionId, FINAL_ON)
    const variance = await decidedBoa(handle.db, world)
    for (const on of ['2027-05-20', '2027-05-21'])
      await handle.db.transaction((tx) =>
        startClocksFor(tx, variance.applicationId, 'decision_filed', on as CivilDate, signal),
      )
    expect(await deliveredEvents(variance.applicationId)).toHaveLength(1)
  })

  it('refuses a second final approval', async () => {
    const sitePlan = await approvedSitePlan()
    expect(await markLast(sitePlan.decisionId, FINAL_ON)).toMatchObject({ ok: true })
    expect(await markLast(sitePlan.decisionId, '2027-05-13')).toMatchObject({ ok: false })
    expect(await projectFinality(handle.db, world.projectId, signal)).toMatchObject({
      finalOn: FINAL_ON,
    })
  })
})

async function administrativeAppealHeardAs(heardAs: string, decidedOn: string) {
  const applicationId = await issuedPermit(handle.db, { ...world, reviewPanelId: '' })
  const [row] = await handle.db
    .select({ number: applications.number })
    .from(applications)
    .where(eq(applications.id, applicationId))
  const root = await recordAdministrativeDecision(
    handle.db,
    world.staff,
    {
      applicationNumber: row?.number ?? '',
      occurredOn: decidedOn as CivilDate,
      now: at(decidedOn),
    },
    signal,
  )
  if (!root.ok) throw new TypeError(root.error)
  const opened = await handle.db.transaction((tx) =>
    openAppeal(
      tx,
      world.staff,
      {
        routeKey: 'me.admin_to_boa',
        parent: { nodeId: root.value.nodeId },
        filedOn: '2027-05-14' as CivilDate,
        appellantName: 'Abutter',
        heardAsApplicationId: heardAs,
      },
      signal,
      at('2027-05-14'),
    ),
  )
  if (!opened.ok) throw new TypeError(JSON.stringify(opened.error))
  return opened.value.nodeId ?? ''
}

describe('a Maine administrative appeal heard as a project member while the project is final', () => {
  it('gives the member the final approval when the board grants the appeal', async () => {
    const sitePlan = await approvedSitePlan()
    expect(await markLast(sitePlan.decisionId, FINAL_ON)).toMatchObject({ ok: true })
    const heardAs = await submitBoardApplication(handle.db, world, BOA_ADMIN_TYPE, '2027-05-13')
    const appealNode = await administrativeAppealHeardAs(heardAs, '2027-05-13')
    const vote = {
      parentId: appealNode,
      kind: 'appeals_decision',
      outcome: 'granted',
      linked: 'no',
      occurredOn: '2027-05-20',
    }
    const { addAppealNodeAction } = await import(
      '@/app/(staff)/staff/boards/hearings/decisionActions'
    )
    const posted = await postAction(
      handle.db,
      world.staff,
      addAppealNodeAction,
      vote,
      at('2027-05-20'),
    )
    expect(posted, JSON.stringify(posted)).toMatchObject({ ok: true })
    expect((await deliveredEvents(heardAs)).map((e) => e.eventKey)).toEqual([
      'project_final_approval',
    ])
    expect(await startedOn(heardAs, VARIANCE_WINDOW)).toEqual([FINAL_ON])
  })
})
