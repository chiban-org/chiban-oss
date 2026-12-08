import { and, eq, ne } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, boardMemberships, users } from '@/db/schema'
import { recordDisqualification } from '@/features/lifecycle/disqualifications/store'
import { moveProblemCopy } from '@/features/lifecycle/moveProblemCopy'
import { PROBLEM_COPY } from '@/features/lifecycle/vocabulary/votes/index'
import { setActivePackForTest } from '@/features/packs/registry'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { postBoardVote } from '@/test/packs/xx/vocabulary/votesBoardVote'
import { ADVISORY_VOTE, XX_ROSTER_PACK } from '@/test/packs/xx/vocabulary/votesRoster'
import { SEEK_USE_VARIANCE, XX_CLASS_ONE } from '@/test/packs/xx/vocabulary/votesSeats'
import {
  SEVENTH_MEMBER,
  setupVotesWorld,
  VOTE_DAY,
  type VotesWorld,
  votesCase,
} from '@/test/packs/xx/vocabulary/votesWorld'
import { submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

let handle: TestDb
let world: VotesWorld
let applicationId: string

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function userIdOf(name: string): Promise<string> {
  const [row] = await handle.db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.displayName, name))
  return row?.id ?? ''
}

async function membershipOf(name: string, onLandBoard: boolean): Promise<string> {
  const board = onLandBoard
    ? eq(boardMemberships.boardId, world.landBoardId)
    : ne(boardMemberships.boardId, world.landBoardId)
  const [row] = await handle.db
    .select({ id: boardMemberships.id })
    .from(boardMemberships)
    .where(and(eq(boardMemberships.userId, await userIdOf(name)), board))
  return row?.id ?? ''
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupVotesWorld(handle.db, XX_ROSTER_PACK)
  await handle.db
    .update(boardMemberships)
    .set({ seatClass: XX_CLASS_ONE })
    .where(eq(boardMemberships.id, await membershipOf(SEVENTH_MEMBER, true)))
  applicationId = await votesCase(world)
  const sought = await submitPanelForm(
    handle.db,
    world.staff,
    { kind: 'application', id: applicationId },
    SEEK_USE_VARIANCE,
    { acted_on: '2027-04-01' },
    at('2027-04-01'),
  )
  expect(sought).toMatchObject({ ok: true })
})

const FIVE = {
  'Avery Stone': 'for',
  'Robin Vale': 'for',
  'Morgan Reed': 'for',
  'Casey Lund': 'against',
  'Drew Hale': 'against',
}

describe('the members a seat-checked vote counts', () => {
  it('leaves an excluded member who is also disqualified out of the eligible count once', async () => {
    const made = await handle.db.transaction(
      async (tx) =>
        await recordDisqualification(
          tx,
          world.staff,
          {
            case: { kind: 'application', id: applicationId },
            userId: await userIdOf(SEVENTH_MEMBER),
            ground: 'Owns the abutting lot',
            kind: 'recused',
            recordedOn: '2027-04-02' as CivilDate,
          },
          signal,
        ),
    )
    expect(made).toMatchObject({ ok: true })
    expect(
      await postBoardVote(world, world.staff, applicationId, { outcome: 'approved', votes: FIVE }),
    ).toEqual({ ok: false, error: moveProblemCopy('majority_of_entire_body_required') })
    expect(
      await postBoardVote(world, world.staff, applicationId, {
        outcome: 'approved',
        votes: { ...FIVE, 'Casey Lund': 'for', 'Sam Pike': 'against' },
      }),
    ).toMatchObject({ ok: true })
  })

  it('refuses a membership of another board on a generic-panel ballot', async () => {
    const line = async (name: string, vote: string, onLandBoard = true) =>
      `${await membershipOf(name, onLandBoard)} | ${vote}`
    const ballot = [
      await line('Avery Stone', 'for'),
      await line('Robin Vale', 'for'),
      await line('Morgan Reed', 'for'),
      await line('Casey Lund', 'against'),
      await line('Drew Hale', 'against'),
      await line('Robin Vale', 'for', false),
    ].join('\n')
    const posted = await submitPanelForm(
      handle.db,
      world.staff,
      { kind: 'application', id: applicationId },
      ADVISORY_VOTE,
      {
        outcome: 'approved',
        voted_on: VOTE_DAY,
        motion: 'Advise approval.',
        votes_for: '4',
        votes_against: '2',
        votes_abstain: '0',
        votes_recused: '0',
        member_votes: ballot,
      },
      at(VOTE_DAY),
    )
    expect(posted).toEqual({ ok: false, error: PROBLEM_COPY.member_not_seated })
    const [app] = await handle.db
      .select({ state: applications.state })
      .from(applications)
      .where(eq(applications.id, applicationId))
    expect(app?.state).toBe('under_review')
  })
})
