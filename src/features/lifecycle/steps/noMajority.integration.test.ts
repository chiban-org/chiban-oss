import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { applications, boardDecisions } from '@/db/schema'
import { parseVotes } from '@/features/decisions/formParsing'
import { recordNoMajority } from '@/features/decisions/noMajorityVote'
import { caseEventsFor } from '@/features/lifecycle/store/events'
import { PROBLEM_COPY } from '@/features/lifecycle/vocabulary/votes/index'
import { setActivePackForTest } from '@/features/packs/registry'
import type { LifecycleTransition } from '@/features/packs/schema'
import { closureLockFirst } from '@/test/caseLockRace'
import { makeTestDb, type TestDb } from '@/test/db'
import { postBoardVote } from '@/test/packs/xx/vocabulary/votesBoardVote'
import { XX_BOARDS_ACT_3, xxVotesPack } from '@/test/packs/xx/vocabulary/votesPack'
import {
  ballotLines,
  castBy,
  landBoardMeeting,
  seatMember,
  setupVotesWorld,
  type VotesWorld,
  votesCase,
} from '@/test/packs/xx/vocabulary/votesWorld'
import type { CivilDate } from '@/types/civilDate'
import { err } from '@/types/result'

const DECISIONS = ['approved', 'approved_with_conditions', 'denied']
const NO_MAJORITY_EVENT = 'xx.no_majority_recorded'
const DECIDED_EVENTS = ['board_vote', 'final_action_taken']

const THREE_QUARTERS_OF_ELIGIBLE = xxVotesPack({
  decide: (t) => ({
    ...t,
    action: {
      type: 'body_vote',
      outcomes: DECISIONS,
      bodySize: true,
      denominator: 'eligible',
      floor: 5,
      thresholds: [{ votes: { fraction: [3, 4] } }],
    },
    citation: XX_BOARDS_ACT_3,
  }),
})

const CLOSE_AFTER_NO_MAJORITY: LifecycleTransition = {
  key: 'close_after_no_majority',
  label: 'Close after a vote with no majority',
  from: 'under_review',
  to: 'denied',
  action: { type: 'staff_action' },
  actors: ['official'],
  when: { fact: 'event', event: NO_MAJORITY_EVENT, occurred: true },
  citation: XX_BOARDS_ACT_3,
}

const NO_MAJORITY = xxVotesPack({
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
      no_majority: [NO_MAJORITY_EVENT],
    },
    citation: XX_BOARDS_ACT_3,
  }),
  transitions: [CLOSE_AFTER_NO_MAJORITY],
  events: [{ key: NO_MAJORITY_EVENT, label: 'No majority' }],
})

let handle: TestDb
let world: VotesWorld

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function stateOf(applicationId: string): Promise<string | undefined> {
  const [row] = await handle.db
    .select({ state: applications.state })
    .from(applications)
    .where(eq(applications.id, applicationId))
  return row?.state
}

describe('a three-quarters vote over eligible members with a floor', () => {
  it('carries with four of seven seats and three recused, and refuses three', async () => {
    handle = await makeTestDb()
    world = await setupVotesWorld(handle.db, THREE_QUARTERS_OF_ELIGIBLE)
    const refused = await votesCase(world)
    expect(
      await postBoardVote(world, world.staff, refused, {
        outcome: 'approved',
        votes: castBy({ for: 3, against: 1, recused: 3 }),
      }),
    ).toEqual({ ok: false, error: PROBLEM_COPY.threshold_not_met })
    expect(await stateOf(refused)).toBe('under_review')
    const carried = await votesCase(world)
    expect(
      await postBoardVote(world, world.staff, carried, {
        outcome: 'approved',
        votes: castBy({ for: 4, recused: 3 }),
      }),
    ).toMatchObject({ ok: true })
    expect(await stateOf(carried)).toBe('decided')
  })
})

describe('a vote with no majority', () => {
  it('records no majority and keeps the case in its state', async () => {
    handle = await makeTestDb()
    world = await setupVotesWorld(handle.db, NO_MAJORITY)
    const applicationId = await votesCase(world)
    expect(
      await postBoardVote(world, world.staff, applicationId, {
        outcome: 'no_majority',
        votes: castBy({ for: 3, against: 3, abstain: 1 }),
      }),
    ).toMatchObject({ ok: true })
    expect(await stateOf(applicationId)).toBe('under_review')
    const events = await caseEventsFor(handle.db, { kind: 'application', id: applicationId })
    expect(events.map((e) => e.key)).toContain(NO_MAJORITY_EVENT)
    expect(
      await handle.db
        .select()
        .from(boardDecisions)
        .where(eq(boardDecisions.applicationId, applicationId)),
    ).toEqual([])
  })

  it('refuses no majority when the votes carry', async () => {
    handle = await makeTestDb()
    world = await setupVotesWorld(handle.db, NO_MAJORITY)
    const applicationId = await votesCase(world)
    expect(
      await postBoardVote(world, world.staff, applicationId, {
        outcome: 'no_majority',
        votes: castBy({ for: 4, against: 3 }),
      }),
    ).toEqual({ ok: false, error: PROBLEM_COPY.votes_carry })
    expect(await stateOf(applicationId)).toBe('under_review')
  })
})

describe('the body size from the roster', () => {
  it('leaves alternates and clerks out of the seats', async () => {
    handle = await makeTestDb()
    world = await setupVotesWorld(handle.db, NO_MAJORITY)
    await seatMember(handle.db, world, 'Quinn Ward', 'alternate')
    await seatMember(handle.db, world, 'Reese Hart', 'clerk')
    const applicationId = await votesCase(world)
    expect(
      await postBoardVote(world, world.staff, applicationId, {
        outcome: 'approved',
        votes: castBy({ for: 4, against: 3 }),
      }),
    ).toMatchObject({ ok: true })
  })
})

describe('recording no majority', () => {
  it('waits for an office closure edit before it locks the application', async () => {
    handle = await makeTestDb()
    world = await setupVotesWorld(handle.db, NO_MAJORITY)
    const applicationId = await votesCase(world)
    const votes = parseVotes(ballotLines(castBy({ for: 3, against: 3, abstain: 1 })))
    const meetingId = await landBoardMeeting(world)
    const race = await closureLockFirst(
      handle.db,
      { kind: 'application', id: applicationId },
      async () => {
        const recorded = await recordNoMajority(
          handle.db,
          world.staff,
          {
            applicationId,
            hearingId: null,
            meetingId,
            votedOn: '2027-04-14' as CivilDate,
            motion: 'Move to approve.',
            votes: votes ?? { for: 0, against: 0, abstain: 0, members: [] },
            findings: 'The plan meets the ordinance.',
          },
          new AbortController().signal,
          new Date('2027-04-14T16:00:00Z'),
        )
        return recorded.ok ? recorded : err(JSON.stringify(recorded.error))
      },
    )
    expect(race.result).toMatchObject({ ok: true })
    expect({ waited: race.waited, free: race.free }).toEqual({ waited: 'blocked', free: true })
  })
})
