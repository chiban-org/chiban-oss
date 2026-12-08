import { and, eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { applications, boardMemberships, users } from '@/db/schema'
import { PROBLEM_COPY } from '@/features/lifecycle/vocabulary/votes/index'
import { setActivePackForTest } from '@/features/packs/registry'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { postBoardVote } from '@/test/packs/xx/vocabulary/votesBoardVote'
import {
  SEEK_USE_VARIANCE,
  XX_CLASS_ONE,
  XX_SEATS_CITY,
  XX_SEATS_ETJ,
  XX_SEATS_PACK,
} from '@/test/packs/xx/vocabulary/votesSeats'
import {
  SEVENTH_MEMBER,
  setupVotesWorld,
  type VotesWorld,
  votesCase,
} from '@/test/packs/xx/vocabulary/votesWorld'
import { postAction, submitPanelForm } from '@/test/panelForm'

const CLASS_ONE_MEMBER = SEVENTH_MEMBER
const ETJ_MEMBER = 'Sam Pike'
const UNKNOWN_CLASS = 'Choose a seat class this state declares.'

let handle: TestDb
let world: VotesWorld

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function postSeat(name: string, change: { seatClass?: string; extraterritorial?: string }) {
  const [row] = await handle.db
    .select({ id: boardMemberships.id, email: users.email })
    .from(boardMemberships)
    .innerJoin(users, eq(users.id, boardMemberships.userId))
    .where(and(eq(users.displayName, name), eq(boardMemberships.boardId, world.landBoardId)))
  const { updateMemberAction } = await import('@/app/(staff)/staff/boards/members/actions')
  return await postAction(
    handle.db,
    world.admin,
    updateMemberAction,
    {
      membershipId: row?.id ?? '',
      displayName: name,
      email: row?.email ?? '',
      boardId: world.landBoardId,
      title: 'member',
      termStart: '2026-01-01',
      ...change,
    },
    at('2027-03-01'),
  )
}

async function setSeat(name: string, change: { seatClass?: string; extraterritorial?: string }) {
  expect(await postSeat(name, change)).toMatchObject({ ok: true })
}

async function seatOf(name: string) {
  const [row] = await handle.db
    .select({
      seatClass: boardMemberships.seatClass,
      extraterritorial: boardMemberships.extraterritorial,
    })
    .from(boardMemberships)
    .innerJoin(users, eq(users.id, boardMemberships.userId))
    .where(and(eq(users.displayName, name), eq(boardMemberships.boardId, world.landBoardId)))
  return row
}

async function caseIn(area: string, useVariance: boolean): Promise<string> {
  handle = await makeTestDb()
  world = await setupVotesWorld(handle.db, XX_SEATS_PACK)
  await setSeat(CLASS_ONE_MEMBER, { seatClass: XX_CLASS_ONE })
  await setSeat(ETJ_MEMBER, { extraterritorial: 'yes' })
  const applicationId = await votesCase(world)
  await handle.db
    .update(applications)
    .set({ areaKey: area })
    .where(eq(applications.id, applicationId))
  if (useVariance) {
    const sought = await submitPanelForm(
      handle.db,
      world.staff,
      { kind: 'application', id: applicationId },
      SEEK_USE_VARIANCE,
      { acted_on: '2027-04-01' },
      at('2027-04-01'),
    )
    expect(sought).toMatchObject({ ok: true })
  }
  return applicationId
}

const FIVE = {
  'Avery Stone': 'for',
  'Robin Vale': 'for',
  'Morgan Reed': 'for',
  'Casey Lund': 'against',
  'Drew Hale': 'against',
}

function vote(applicationId: string, votes: Record<string, string>) {
  return postBoardVote(world, world.staff, applicationId, { outcome: 'approved', votes })
}

describe('seat classes and extraterritorial members', () => {
  it('refuses a class-one vote on a use variance and counts the majority over six', async () => {
    const applicationId = await caseIn(XX_SEATS_ETJ, true)
    expect(await vote(applicationId, { ...FIVE, [CLASS_ONE_MEMBER]: 'for' })).toEqual({
      ok: false,
      error: 'A member in the Class I seat cannot vote on this case.',
    })
    expect(await vote(applicationId, { ...FIVE, [ETJ_MEMBER]: 'abstain' })).toEqual({
      ok: false,
      error:
        'Overriding the recommendation, or adopting after a tie, needs a majority of the entire body.',
    })
    expect(
      await vote(applicationId, { ...FIVE, 'Casey Lund': 'for', [ETJ_MEMBER]: 'against' }),
    ).toMatchObject({ ok: true })
  })

  it('refuses the extraterritorial vote outside the area and counts the majority over five', async () => {
    const applicationId = await caseIn(XX_SEATS_CITY, true)
    expect(await vote(applicationId, { ...FIVE, [ETJ_MEMBER]: 'for' })).toEqual({
      ok: false,
      error: PROBLEM_COPY.extraterritorial_member_voted,
    })
    expect(await vote(applicationId, FIVE)).toMatchObject({ ok: true })
  })

  it('counts the class-one and extraterritorial members when neither rule applies', async () => {
    const applicationId = await caseIn(XX_SEATS_ETJ, false)
    expect(await vote(applicationId, FIVE)).toEqual({
      ok: false,
      error:
        'Overriding the recommendation, or adopting after a tie, needs a majority of the entire body.',
    })
    expect(
      await vote(applicationId, { ...FIVE, [CLASS_ONE_MEMBER]: 'for', [ETJ_MEMBER]: 'against' }),
    ).toMatchObject({ ok: true })
  })
})

describe('seat settings on a board member', () => {
  it('keeps the seat when the form leaves it out, clears it when blank, and refuses an unknown class', async () => {
    await caseIn(XX_SEATS_CITY, false)
    expect(await seatOf(CLASS_ONE_MEMBER)).toEqual({
      seatClass: XX_CLASS_ONE,
      extraterritorial: false,
    })
    await setSeat(CLASS_ONE_MEMBER, {})
    expect(await seatOf(CLASS_ONE_MEMBER)).toEqual({
      seatClass: XX_CLASS_ONE,
      extraterritorial: false,
    })
    expect(await postSeat(CLASS_ONE_MEMBER, { seatClass: 'xx.class_nine' })).toEqual({
      ok: false,
      error: UNKNOWN_CLASS,
      fieldErrors: { seatClass: UNKNOWN_CLASS },
    })
    await setSeat(CLASS_ONE_MEMBER, { seatClass: '', extraterritorial: 'no' })
    expect(await seatOf(CLASS_ONE_MEMBER)).toEqual({ seatClass: null, extraterritorial: false })
    await setSeat(ETJ_MEMBER, { extraterritorial: 'no' })
    expect(await seatOf(ETJ_MEMBER)).toEqual({ seatClass: null, extraterritorial: false })
  })
})
