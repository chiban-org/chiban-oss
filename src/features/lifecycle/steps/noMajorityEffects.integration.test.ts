import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { appealNodes } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { postBoardVote } from '@/test/packs/xx/vocabulary/votesBoardVote'
import { XX_BOARDS_ACT_3, xxVotesPack } from '@/test/packs/xx/vocabulary/votesPack'
import {
  castBy,
  setupVotesWorld,
  type VotesWorld,
  votesCase,
} from '@/test/packs/xx/vocabulary/votesWorld'

const DECISIONS = ['approved', 'approved_with_conditions', 'denied']
const DECIDED_EVENTS = ['board_vote', 'final_action_taken']

const NO_MAJORITY_WITH_NODE = xxVotesPack({
  decide: (t) => ({
    ...t,
    to: {
      approved: 'decided',
      approved_with_conditions: 'decided',
      denied: 'denied',
      no_majority: null,
    },
    action: {
      type: 'body_vote',
      outcomes: DECISIONS,
      noMajority: true,
      bodySize: true,
      thresholds: [{ votes: 'majority_of_entire_body' }],
    },
    emits: [],
    outcomeEmits: {
      approved: DECIDED_EVENTS,
      approved_with_conditions: DECIDED_EVENTS,
      denied: DECIDED_EVENTS,
    },
    effects: [{ type: 'add_decision_node', kind: 'planning_decision' }],
    citation: XX_BOARDS_ACT_3,
  }),
})

let handle: TestDb
let world: VotesWorld

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function nodesOf(applicationId: string) {
  return await handle.db
    .select({ kind: appealNodes.kind })
    .from(appealNodes)
    .where(eq(appealNodes.applicationId, applicationId))
}

describe('the effects of a vote with no majority', () => {
  it('runs none of the move’s effects, while a carried vote runs them', async () => {
    handle = await makeTestDb()
    world = await setupVotesWorld(handle.db, NO_MAJORITY_WITH_NODE)
    const tied = await votesCase(world)
    expect(
      await postBoardVote(world, world.staff, tied, {
        outcome: 'no_majority',
        votes: castBy({ for: 3, against: 3, abstain: 1 }),
      }),
    ).toMatchObject({ ok: true })
    expect(await nodesOf(tied)).toEqual([])
    const carried = await votesCase(world)
    expect(
      await postBoardVote(world, world.staff, carried, {
        outcome: 'approved',
        votes: castBy({ for: 4, against: 3 }),
      }),
    ).toMatchObject({ ok: true })
    expect(await nodesOf(carried)).toContainEqual({ kind: 'planning_decision' })
  })
})
