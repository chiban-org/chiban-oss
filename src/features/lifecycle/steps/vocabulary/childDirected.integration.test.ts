import { afterEach, describe, expect, it } from 'vitest'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { PROBLEM_COPY } from '@/features/lifecycle/vocabulary/votes/index'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { boardTypeBody } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { postBoardVote } from '@/test/packs/xx/vocabulary/votesBoardVote'
import {
  AGENCY_DECIDE,
  XX_AGENCY_KEY,
  XX_AGENCY_TYPE,
  XX_REGIONAL_LINK,
  XX_REGIONAL_PACK,
} from '@/test/packs/xx/vocabulary/votesRegional'
import {
  castBy,
  setupVotesWorld,
  type VotesWorld,
  votesCase,
} from '@/test/packs/xx/vocabulary/votesWorld'
import { submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const DRAINAGE = 'Before issuance: Submit a drainage plan.'
const BUFFER = 'Keep a 50 foot buffer to the wetland.'

let handle: TestDb
let world: VotesWorld

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function townCaseWithAgency(outcome: string, conditions: string): Promise<string> {
  handle = await makeTestDb()
  world = await setupVotesWorld(handle.db, XX_REGIONAL_PACK)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    XX_AGENCY_TYPE,
    boardTypeBody(XX_AGENCY_KEY, XX_AGENCY_TYPE, XX_AGENCY_TYPE, {}, XX_REGIONAL_PACK),
  )
  const town = await votesCase(world)
  const agency = await makeApplication(
    handle.db,
    world,
    { state: 'reviewing', receivedDate: '2027-03-02' },
    at('2027-03-02'),
    XX_AGENCY_TYPE,
  )
  const agencyRef = { kind: 'application' as const, id: agency.applicationId }
  await handle.db.transaction((tx) =>
    linkCases(tx, {
      linkKind: XX_REGIONAL_LINK,
      from: agencyRef,
      to: { kind: 'application', id: town },
      targetTransitionId: null,
      createdOn: '2027-03-02' as CivilDate,
    }),
  )
  const decided = await submitPanelForm(
    handle.db,
    world.staff,
    agencyRef,
    AGENCY_DECIDE,
    { acted_on: '2027-04-01', outcome, ...(conditions === '' ? {} : { conditions }) },
    at('2027-04-01'),
  )
  expect(decided).toMatchObject({ ok: true })
  return town
}

describe('a town vote directed by the regional agency', () => {
  it('needs every agency condition, in any order and trimmed', async () => {
    const town = await townCaseWithAgency('approve', `${DRAINAGE}\n${BUFFER}`)
    const vote = { outcome: 'approved_with_conditions', votes: castBy({ for: 5, against: 2 }) }
    expect(await postBoardVote(world, world.staff, town, { ...vote, conditions: BUFFER })).toEqual({
      ok: false,
      error: PROBLEM_COPY.child_conditions_missing,
    })
    expect(
      await postBoardVote(world, world.staff, town, {
        ...vote,
        conditions: `  ${BUFFER}  \n${DRAINAGE}\nLight the entrance.`,
      }),
    ).toMatchObject({ ok: true })
  })

  it('refuses an approval when the agency disapproved', async () => {
    const town = await townCaseWithAgency('disapprove', '')
    expect(
      await postBoardVote(world, world.staff, town, {
        outcome: 'approved',
        votes: castBy({ for: 5, against: 2 }),
      }),
    ).toEqual({
      ok: false,
      error: 'The linked decision directs this vote to record denied.',
    })
    expect(
      await postBoardVote(world, world.staff, town, {
        outcome: 'denied',
        votes: castBy({ for: 5, against: 2 }),
        reasons: 'The regional agency disapproved the plan.',
      }),
    ).toMatchObject({ ok: true })
  })
})
