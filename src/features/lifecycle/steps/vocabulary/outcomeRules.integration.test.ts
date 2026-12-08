import { afterEach, describe, expect, it } from 'vitest'
import { moveProblemCopy } from '@/features/lifecycle/moveProblemCopy'
import { setActivePackForTest } from '@/features/packs/registry'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { postBoardVote } from '@/test/packs/xx/vocabulary/votesBoardVote'
import {
  NOTE_DEEMED,
  type OutcomeRuleArm,
  REVIEW_VOTE,
  xxDeemedPack,
} from '@/test/packs/xx/vocabulary/votesDeemed'
import {
  castBy,
  setupVotesWorld,
  type VotesWorld,
  votesCase,
} from '@/test/packs/xx/vocabulary/votesWorld'
import { submitPanelForm } from '@/test/panelForm'

const REASONS = 'The access drive cannot carry emergency vehicles.'
const DENIAL = { outcome: 'denied', votes: castBy({ for: 4, against: 3 }), reasons: REASONS }

let handle: TestDb
let world: VotesWorld

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function caseUnder(arm: OutcomeRuleArm, deemed: boolean): Promise<string> {
  handle = await makeTestDb()
  world = await setupVotesWorld(handle.db, xxDeemedPack(arm))
  const applicationId = await votesCase(world)
  if (deemed) {
    const noted = await submitPanelForm(
      handle.db,
      world.staff,
      { kind: 'application', id: applicationId },
      NOTE_DEEMED,
      {},
      at('2027-04-01'),
    )
    expect(noted).toMatchObject({ ok: true })
  }
  return applicationId
}

function reviewVote(applicationId: string, findings: string) {
  return submitPanelForm(
    handle.db,
    world.staff,
    { kind: 'application', id: applicationId },
    REVIEW_VOTE,
    {
      outcome: 'denied',
      voted_on: '2027-04-14',
      motion: 'Move to deny.',
      votes_for: '4',
      votes_against: '3',
      votes_abstain: '0',
      votes_recused: '0',
      findings,
    },
    at('2027-04-14'),
  )
}

describe('outcome rules once a deemed approval has fired', () => {
  it('records a denial with findings through the board decision form', async () => {
    const applicationId = await caseUnder({ requires: ['findings'] }, true)
    expect(await postBoardVote(world, world.staff, applicationId, DENIAL)).toMatchObject({
      ok: true,
    })
  })

  it('refuses a denial the rule blocks through the board decision form', async () => {
    const applicationId = await caseUnder({ blocked: true }, true)
    expect(await postBoardVote(world, world.staff, applicationId, DENIAL)).toEqual({
      ok: false,
      error: 'The law does not allow this vote to record denied now.',
    })
  })

  it('records a denial as today when the deemed approval has not fired', async () => {
    const applicationId = await caseUnder({ blocked: true }, false)
    expect(await postBoardVote(world, world.staff, applicationId, DENIAL)).toMatchObject({
      ok: true,
    })
  })

  it('needs findings for a denial on a vote whose findings are otherwise optional', async () => {
    const applicationId = await caseUnder({ requires: ['findings'] }, true)
    expect(await reviewVote(applicationId, '')).toEqual({
      ok: false,
      error: moveProblemCopy('findings_required'),
    })
    expect(await reviewVote(applicationId, 'The drive is too narrow.')).toMatchObject({ ok: true })
  })

  it('takes a denial without findings when the deemed approval has not fired', async () => {
    const applicationId = await caseUnder({ requires: ['findings'] }, false)
    expect(await reviewVote(applicationId, '')).toMatchObject({ ok: true })
  })
})
