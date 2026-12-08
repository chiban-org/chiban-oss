import type { Db } from '@/db/client'
import { boardMemberships, hearings, noticeSets, users } from '@/db/schema'
import type { StatePack } from '@/features/packs/schema'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { boardIdOf, boardTypeBody } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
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

export async function heldHearing(world: VotesWorld, applicationId: string): Promise<string> {
  const [notice] = await world.db
    .insert(noticeSets)
    .values({
      subjectKind: 'hearing',
      subjectId: applicationId,
      applicationId,
      ownerCaseKind: 'application',
      ownerCaseId: applicationId,
      anchorDate: VOTE_DAY,
      noApplicableRequirements: true,
    })
    .returning({ id: noticeSets.id })
  const [hearing] = await world.db
    .insert(hearings)
    .values({
      caseKind: 'application',
      caseId: applicationId,
      applicationId,
      meetingId: await landBoardMeeting(world),
      kind: 'public_hearing',
      status: 'held',
      noticeSetId: notice?.id ?? '',
      heldOn: VOTE_DAY,
      createdBy: world.admin.userId,
    })
    .returning({ id: hearings.id })
  return hearing?.id ?? ''
}
