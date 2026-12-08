import { afterEach, describe, expect, it } from 'vitest'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { PROBLEM_COPY } from '@/features/lifecycle/vocabulary/votes/index'
import { setActivePackForTest } from '@/features/packs/registry'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { applicationDocument } from '@/test/mapAmendmentSteps'
import { postBoardVote } from '@/test/packs/xx/vocabulary/votesBoardVote'
import {
  RECORD_PROTEST,
  XX_PROTEST_PACK,
  XX_PROTEST_VALID,
} from '@/test/packs/xx/vocabulary/votesProtest'
import {
  castBy,
  setupVotesWorld,
  type VotesWorld,
  votesCase,
} from '@/test/packs/xx/vocabulary/votesWorld'
import { submitPanelForm } from '@/test/panelForm'

const P1 = '0b6c3f2e-1d4a-4c8e-9f10-2a6f8e1d4b11'
const P2 = '5e2a9c1b-7d3f-4b6a-8c20-1f9e7d6c5b22'

let handle: TestDb
let world: VotesWorld

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function fileProtest(applicationId: string, outcome: string, signers: string) {
  return await submitPanelForm(
    handle.db,
    world.staff,
    { kind: 'application', id: applicationId },
    RECORD_PROTEST,
    {
      filed_on: '2027-04-01',
      outcome,
      signers,
      document_id: await applicationDocument(handle.db, applicationId, 'Protest petition'),
    },
    at('2027-04-01'),
  )
}

async function events(applicationId: string): Promise<string[]> {
  return (await caseEventsFor(handle.db, { kind: 'application', id: applicationId })).map(
    (e) => e.key,
  )
}

describe('a protest petition', () => {
  it('makes adoption need three quarters of the entire body once it is valid', async () => {
    handle = await makeTestDb()
    world = await setupVotesWorld(handle.db, XX_PROTEST_PACK)
    const applicationId = await votesCase(world)
    expect(await fileProtest(applicationId, 'valid', `${P1} | 1200\n${P2} | 800`)).toMatchObject({
      ok: true,
    })
    expect(await events(applicationId)).toContain(XX_PROTEST_VALID)
    expect(
      await postBoardVote(world, world.staff, applicationId, {
        outcome: 'approved',
        votes: castBy({ for: 5, against: 2 }),
      }),
    ).toEqual({ ok: false, error: PROBLEM_COPY.threshold_not_met })
    expect(
      await postBoardVote(world, world.staff, applicationId, {
        outcome: 'approved',
        votes: castBy({ for: 6, against: 1 }),
      }),
    ).toMatchObject({ ok: true })
  })

  it('leaves a majority of those voting to adopt when the petition is insufficient', async () => {
    handle = await makeTestDb()
    world = await setupVotesWorld(handle.db, XX_PROTEST_PACK)
    const applicationId = await votesCase(world)
    expect(await fileProtest(applicationId, 'insufficient', `${P1} | 1999`)).toMatchObject({
      ok: true,
    })
    expect(await events(applicationId)).not.toContain(XX_PROTEST_VALID)
    expect(
      await postBoardVote(world, world.staff, applicationId, {
        outcome: 'approved',
        votes: castBy({ for: 4, against: 3 }),
      }),
    ).toMatchObject({ ok: true })
  })

  it('refuses an outcome the signers do not support', async () => {
    handle = await makeTestDb()
    world = await setupVotesWorld(handle.db, XX_PROTEST_PACK)
    const applicationId = await votesCase(world)
    expect(await fileProtest(applicationId, 'valid', `${P1} | 1999`)).toEqual({
      ok: false,
      error: PROBLEM_COPY.protest_outcome_mismatch,
    })
    expect(await events(applicationId)).not.toContain(XX_PROTEST_VALID)
  })

  it('offers the documents of the case for the petition', async () => {
    handle = await makeTestDb()
    world = await setupVotesWorld(handle.db, XX_PROTEST_PACK)
    const applicationId = await votesCase(world)
    const documentId = await applicationDocument(handle.db, applicationId, 'Protest petition')
    const panel = await loadCasePanel(
      handle.db,
      { kind: 'application', id: applicationId },
      world.staff,
      new AbortController().signal,
      at('2027-04-01'),
    )
    const field = panel?.moves
      .find((m) => m.transitionKey === RECORD_PROTEST)
      ?.fields.find((f) => f.key === 'document_id')
    expect(field).toMatchObject({
      type: 'select',
      required: true,
      options: [{ value: documentId, label: 'Protest petition' }],
    })
  })
})
