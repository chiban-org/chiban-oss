import { KY_PACK } from '@packs/ky'
import { KY_MAP_AMENDMENT_PLAN } from '@packs/ky/scenarios/mapAmendmentCases'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { caseTransitions } from '@/db/schema'
import { openAppeal } from '@/features/appeals/openAppeal'
import { setActivePackForTest } from '@/features/packs/registry'
import type { AppealRoute, StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { setupKyFollowUps } from '@/test/kyFollowUpFixtures'
import { stateOf } from '@/test/mapAmendmentFixtures'
import { moveCase } from '@/test/mapAmendmentMoves'
import { atSuiteTime, useSuiteClock } from '@/test/packSuite/clock'
import {
  commissionMeeting,
  must,
  recommendedCase,
  transmitted,
} from '@/test/packSuite/mapAmendments'
import type { SuiteWorld } from '@/test/packSuite/world'
import type { CivilDate } from '@/types/civilDate'

const d = (s: string) => s as CivilDate
const PLAN = KY_MAP_AMENDMENT_PLAN
const signal = new AbortController().signal

const FINAL_ACTION_APPEAL: AppealRoute = {
  key: 'ky.final_action_appeal',
  label: 'Appeal of the final action',
  from: { transitions: ['final_action'] },
  parentLifecycles: ['ky.map_amendment'],
  lifecycle: 'ky.court_petition',
  linkKind: 'ky.appeal_of',
  openWith: 'file',
  node: null,
  windowRuleKey: null,
  citation: {
    label: 'KRS 100.347(3)',
    url: 'https://apps.legislature.ky.gov/law/statutes/statute.aspx?id=56263',
  },
}

const KY_WITH_MOVE_APPEAL: StatePack = {
  ...KY_PACK,
  appealRoutes: [...KY_PACK.appealRoutes, FINAL_ACTION_APPEAL],
}

let handle: TestDb
let world: SuiteWorld

useSuiteClock()
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupKyFollowUps(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function deniedAmendment(votedOn: CivilDate): Promise<string> {
  const meetingId = await commissionMeeting(handle.db, world, PLAN.hearingOn)
  const app = await recommendedCase(handle.db, world, PLAN, meetingId)
  await transmitted(handle.db, world, PLAN, app)
  must(
    'council denial',
    await moveCase(
      handle.db,
      world.staff,
      {
        applicationId: app,
        transitionKey: 'final_action',
        effectiveOn: votedOn,
        payload: {
          outcome: 'denied',
          motion: 'Motion to deny.',
          votes_for: 5,
          votes_against: 2,
          votes_abstain: 0,
          votes_recused: 0,
          findings: 'The proposed zoning is not appropriate for the area.',
          body_size: 7,
          basis: 'commission_record',
        },
      },
      atSuiteTime(votedOn),
    ),
  )
  return app
}

async function finalActionOf(app: string): Promise<string> {
  const [move] = await handle.db
    .select({ id: caseTransitions.id })
    .from(caseTransitions)
    .where(and(eq(caseTransitions.caseId, app), eq(caseTransitions.transitionKey, 'final_action')))
  return move?.id ?? ''
}

describe('an appeal declared from a map amendment move that is not an issuance', () => {
  it('files against the denial without requiring an active permit', async () => {
    const app = await deniedAmendment(d('2027-06-14'))
    expect(await stateOf(handle.db, app)).toMatchObject({ state: 'denied' })
    setActivePackForTest(KY_WITH_MOVE_APPEAL)
    const moveId = await finalActionOf(app)
    const opened = await handle.db.transaction((tx) =>
      openAppeal(
        tx,
        world.staff,
        {
          routeKey: FINAL_ACTION_APPEAL.key,
          parent: { moveId },
          filedOn: d('2027-06-20'),
          appellantName: 'A. Neighbour',
        },
        signal,
        atSuiteTime(d('2027-06-20')),
      ),
    )
    expect(opened).toMatchObject({ ok: true, value: { appealedPermitId: null } })
  })
})
