import type { Db } from '@/db/client'
import { boardMemberships, users } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import type { StatePack } from '@/features/packs/schema'
import type { ActionResult } from '@/server/actionRunner'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { boardIdOf, boardTypeBody } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { postAction } from '@/test/panelForm'
import { XX_VOTES_SITE_KEY, XX_VOTES_TYPE } from './votesPack'

export const VOTE_DAY = '2027-04-14'
export const SEVENTH_MEMBER = 'Jordan Ash'
export const SEATED = [
  'Avery Stone',
  'Robin Vale',
  'Morgan Reed',
  'Casey Lund',
  'Drew Hale',
  'Sam Pike',
  SEVENTH_MEMBER,
] as const

export interface VotesWorld extends AppLifecycleWorld {
  db: Db
  landBoardId: string
}

export async function seatMember(
  db: Db,
  world: VotesWorld,
  name: string,
  title: 'member' | 'alternate' | 'clerk' = 'member',
): Promise<string> {
  const [user] = await db
    .insert(users)
    .values({
      email: `${name.replaceAll(' ', '.').toLowerCase()}@vellmora.example`,
      displayName: name,
      kind: 'public',
    })
    .returning({ id: users.id })
  const [membership] = await db
    .insert(boardMemberships)
    .values({
      userId: user?.id ?? '',
      boardId: world.landBoardId,
      title,
      termStart: '2026-01-01',
      createdBy: world.admin.userId,
    })
    .returning({ id: boardMemberships.id })
  return membership?.id ?? ''
}

export async function setupVotesWorld(db: Db, pack: StatePack): Promise<VotesWorld> {
  const base = await setupAppLifecycleWorld(db, pack)
  await saveAndPublish(
    db,
    base.admin,
    'application_type',
    XX_VOTES_TYPE,
    boardTypeBody(XX_VOTES_SITE_KEY, XX_VOTES_TYPE, XX_VOTES_TYPE, {}, pack),
  )
  const world = { ...base, db, landBoardId: await boardIdOf(db, 'land_board') }
  await seatMember(db, world, SEVENTH_MEMBER)
  return world
}

export async function votesCase(world: VotesWorld): Promise<string> {
  const made = await makeApplication(
    world.db,
    world,
    { state: 'under_review', receivedDate: '2027-03-02', completedDate: '2027-03-24' },
    at('2027-03-02'),
    XX_VOTES_TYPE,
  )
  return made.applicationId
}

export async function landBoardMeeting(world: VotesWorld): Promise<string> {
  const rows = await world.db.query.boardMeetings.findMany({
    where: (m, { and, eq }) => and(eq(m.meetingDate, VOTE_DAY), eq(m.boardId, world.landBoardId)),
  })
  return rows[0]?.id ?? ''
}

export function ballotLines(votes: Readonly<Record<string, string>>): string {
  return Object.entries(votes)
    .map(([name, vote]) => `${name}: ${vote}`)
    .join('\n')
}

export function castBy(counts: {
  for: number
  against?: number
  abstain?: number
  recused?: number
}): Record<string, string> {
  const words = [
    ...Array.from({ length: counts.for }, () => 'for'),
    ...Array.from({ length: counts.against ?? 0 }, () => 'against'),
    ...Array.from({ length: counts.abstain ?? 0 }, () => 'abstain'),
    ...Array.from({ length: counts.recused ?? 0 }, () => 'recused'),
  ]
  return Object.fromEntries(
    SEATED.slice(0, words.length).map((name, i) => [name, words.at(i) ?? '']),
  )
}

export interface BoardVote {
  outcome: string
  votes: Readonly<Record<string, string>>
  findings?: string
  conditions?: string
  reasons?: string
}

export async function postBoardVote(
  world: VotesWorld,
  actor: Actor,
  applicationId: string,
  vote: BoardVote,
): Promise<ActionResult> {
  const { recordDecisionWithoutHearingAction } = await import(
    '@/app/(staff)/staff/boards/hearings/decisionActions'
  )
  return await postAction(
    world.db,
    actor,
    recordDecisionWithoutHearingAction,
    {
      applicationId,
      meetingId: await landBoardMeeting(world),
      votedOn: VOTE_DAY,
      outcome: vote.outcome,
      motion: 'Move on the site plan.',
      votes: ballotLines(vote.votes),
      findings: vote.findings ?? 'The plan meets each criterion of the ordinance.',
      ...(vote.conditions === undefined ? {} : { conditions: vote.conditions }),
      ...(vote.reasons === undefined ? {} : { reasons: vote.reasons }),
    },
    at(VOTE_DAY),
  )
}
