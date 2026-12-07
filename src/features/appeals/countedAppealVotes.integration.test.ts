import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { caseTransitions } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import {
  type AppealCaseWorld,
  appealCaseSteps,
  appealRow,
  setupAppealCaseWorld,
  unwrap,
} from '@/test/appealCaseSteps'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_APPEAL_CASES } from '@/test/packs/xx/appealLifecycles'
import {
  XX_COUNTED_APPEAL_VOTES,
  XX_DEFEATED_REHEARING_MOTION,
} from '@/test/packs/xx/countedAppealVotes'
import { postAction } from '@/test/panelForm'

const { addAppealNodeAction } = await import('@/app/(staff)/staff/boards/hearings/decisionActions')

let handle: TestDb
let w: AppealCaseWorld
let steps: ReturnType<typeof appealCaseSteps>

beforeEach(async () => {
  handle = await makeTestDb()
})

async function worldOn(pack: StatePack = XX_COUNTED_APPEAL_VOTES) {
  w = await setupAppealCaseWorld(handle.db, pack)
  steps = appealCaseSteps(handle.db, w)
}
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function rehearingVote(
  parentId: string,
  counts: Record<string, string>,
  outcome = 'granted',
) {
  return await postAction(
    handle.db,
    w.world.staff,
    addAppealNodeAction,
    {
      parentId,
      kind: 'rehearing_outcome',
      outcome,
      occurredOn: '2027-05-05',
      linked: 'no',
      ...counts,
    },
    at('2027-05-05'),
  )
}

async function ruleMoveOf(appealId: string) {
  const [move] = await handle.db
    .select()
    .from(caseTransitions)
    .where(and(eq(caseTransitions.caseId, appealId), eq(caseTransitions.transitionKey, 'rule')))
  return move
}

describe('vote counts on the appeal node form', () => {
  it('records the counts of a counted appeal vote', async () => {
    await worldOn()
    const { appealId, nodeId } = unwrap(await steps.open('xx.zba_rehearing', '2027-04-20'))
    expect(
      await rehearingVote(nodeId ?? '', {
        votesFor: '3',
        votesAgainst: '1',
        votesAbstain: '1',
        votesRecused: '0',
      }),
    ).toMatchObject({ ok: true })
    expect((await ruleMoveOf(appealId))?.payload).toMatchObject({
      outcome: 'rehearing_granted',
      votes_for: 3,
      votes_against: 1,
      votes_abstain: 1,
      votes_recused: 0,
    })
    expect(await appealRow(handle.db, appealId)).toMatchObject({ state: 'granted' })
  })

  it('asks for the counts when the appeal vote is counted', async () => {
    await worldOn()
    const { appealId, nodeId } = unwrap(await steps.open('xx.zba_rehearing', '2027-04-20'))
    expect(await rehearingVote(nodeId ?? '', {})).toMatchObject({
      ok: false,
      fieldErrors: { votesFor: 'Enter how many members voted for and against.' },
    })
    expect(await appealRow(handle.db, appealId)).toMatchObject({ state: 'filed' })
  })

  it('refuses counts that do not carry the motion', async () => {
    await worldOn()
    const { appealId, nodeId } = unwrap(await steps.open('xx.zba_rehearing', '2027-04-20'))
    expect(await rehearingVote(nodeId ?? '', { votesFor: '1', votesAgainst: '2' })).toMatchObject({
      ok: false,
      fieldErrors: {
        votesFor: 'The motion did not carry. Record a vote with more votes for it than against.',
      },
    })
    expect(await appealRow(handle.db, appealId)).toMatchObject({ state: 'filed' })
  })

  it('records a denial as a carried motion to deny', async () => {
    await worldOn()
    const { appealId, nodeId } = unwrap(await steps.open('xx.zba_rehearing', '2027-04-20'))
    expect(
      await rehearingVote(nodeId ?? '', { votesFor: '3', votesAgainst: '0' }, 'denied'),
    ).toMatchObject({ ok: true })
    expect(await appealRow(handle.db, appealId)).toMatchObject({ state: 'denied' })
  })

  it('refuses a denial entered as a defeated motion unless the vote declares it', async () => {
    await worldOn()
    const refused = unwrap(await steps.open('xx.zba_rehearing', '2027-04-20'))
    expect(
      await rehearingVote(refused.nodeId ?? '', { votesFor: '1', votesAgainst: '2' }, 'denied'),
    ).toMatchObject({ ok: false, fieldErrors: { votesFor: expect.any(String) } })
  })

  it('records a defeated motion as a denial when the vote declares it', async () => {
    await worldOn(XX_DEFEATED_REHEARING_MOTION)
    const { appealId, nodeId } = unwrap(await steps.open('xx.zba_rehearing', '2027-04-20'))
    expect(
      await rehearingVote(nodeId ?? '', { votesFor: '1', votesAgainst: '2' }, 'denied'),
    ).toMatchObject({ ok: true })
    expect(await appealRow(handle.db, appealId)).toMatchObject({ state: 'denied' })
  })

  it('drops counts posted for a vote the pack does not count', async () => {
    await worldOn(XX_APPEAL_CASES)
    const { appealId, nodeId } = unwrap(await steps.open('xx.zba_rehearing', '2027-04-20'))
    expect(await rehearingVote(nodeId ?? '', { votesFor: '3', votesAgainst: '1' })).toMatchObject({
      ok: true,
    })
    expect((await ruleMoveOf(appealId))?.payload).not.toHaveProperty('votes_for')
  })
})
