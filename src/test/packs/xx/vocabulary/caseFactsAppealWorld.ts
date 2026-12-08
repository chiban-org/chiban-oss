import { and, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { appealNodes, hearings, noticeSets } from '@/db/schema'
import { openAppeal } from '@/features/appeals/openAppeal'
import { markProperlyNoticed } from '@/features/hearings/hearings'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { StatePack } from '@/features/packs/schema'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { boardIdOf, boardTypeBody, scheduleMeetings } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { postAction } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'
import { XX_CLASS_REVIEW } from './caseFactsAppeals'

const signal = new AbortController().signal
const TYPE = 'CR'
const MEETING_ON = '2027-04-15'
const VOTES = ['Avery Stone: for', 'Robin Vale: for', 'Morgan Reed: for', 'Drew Hale: against']

export async function setupClassWorld(db: Db, pack: StatePack): Promise<AppLifecycleWorld> {
  const world = await setupAppLifecycleWorld(db, pack)
  await saveAndPublish(
    db,
    world.admin,
    'application_type',
    TYPE,
    boardTypeBody(XX_CLASS_REVIEW, TYPE, TYPE, {}, pack),
  )
  await scheduleMeetings(db, world.staff, 'appeals', [MEETING_ON])
  return world
}

export async function submittedReview(
  db: Db,
  world: AppLifecycleWorld,
  receivedOn = '2027-03-02',
): Promise<CaseRef> {
  const made = await makeApplication(
    db,
    world,
    { state: 'submitted', receivedDate: receivedOn },
    at(receivedOn),
    TYPE,
  )
  return { kind: 'application', id: made.applicationId }
}

async function panelMeeting(db: Db): Promise<string> {
  const boardId = await boardIdOf(db, 'review_panel')
  const rows = await db.query.boardMeetings.findMany({
    where: (m, { and: all, eq: equals }) =>
      all(equals(m.meetingDate, MEETING_ON), equals(m.boardId, boardId)),
  })
  return rows[0]?.id ?? ''
}

export async function scheduledHearing(
  db: Db,
  world: AppLifecycleWorld,
  target: CaseRef,
): Promise<string> {
  const { scheduleHearingAction } = await import('@/app/(staff)/staff/boards/hearings/actions')
  const sent = await postAction(
    db,
    world.staff,
    scheduleHearingAction,
    { applicationId: target.id, meetingId: await panelMeeting(db), kind: 'public_hearing' },
    at('2027-03-09'),
  )
  if (!sent.ok) throw new AppError(ErrorIds.DB_INVARIANT, `schedule: ${sent.error}`)
  const [row] = await db.select().from(hearings).where(eq(hearings.applicationId, target.id))
  return row?.id ?? ''
}

export async function markHeldByHand(db: Db, hearingId: string): Promise<void> {
  await db
    .update(hearings)
    .set({ status: 'held', heldOn: MEETING_ON })
    .where(eq(hearings.id, hearingId))
}

export async function markHeldThroughForm(
  db: Db,
  world: AppLifecycleWorld,
  held: { hearingId: string; participants: string },
) {
  const { hearingId, participants } = held
  const [hearing] = await db.select().from(hearings).where(eq(hearings.id, hearingId))
  if (hearing === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no hearing')
  const now = at(MEETING_ON)
  await db
    .update(noticeSets)
    .set({ noApplicableRequirements: true })
    .where(eq(noticeSets.id, hearing.noticeSetId))
  const noticed = await markProperlyNoticed(db, world.staff, hearingId, signal, now)
  if (!noticed.ok)
    throw new AppError(
      ErrorIds.DB_INVARIANT,
      `not properly noticed: ${JSON.stringify(noticed.error)}`,
    )
  const { markHeldAction } = await import('@/app/(staff)/staff/boards/hearings/actions')
  return await postAction(
    db,
    world.staff,
    markHeldAction,
    { hearingId, heldOn: MEETING_ON, participants },
    at('2027-04-16'),
  )
}

export async function decideAtHearing(
  db: Db,
  world: AppLifecycleWorld,
  target: CaseRef,
  hearingId: string,
): Promise<string> {
  const { recordDecisionAction } = await import(
    '@/app/(staff)/staff/boards/hearings/decisionActions'
  )
  const sent = await postAction(
    db,
    world.staff,
    recordDecisionAction,
    {
      applicationId: target.id,
      hearingId,
      votedOn: MEETING_ON,
      outcome: 'approved',
      motion: 'Move to approve as presented.',
      votes: VOTES.join('\n'),
      findings: 'The proposal meets each criterion of the ordinance.',
    },
    at('2027-04-16'),
  )
  if (!sent.ok) throw new AppError(ErrorIds.DB_INVARIANT, `decide: ${sent.error}`)
  const [node] = await db
    .select({ id: appealNodes.id })
    .from(appealNodes)
    .where(and(eq(appealNodes.applicationId, target.id), eq(appealNodes.kind, 'appeals_decision')))
  if (node === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'the decision wrote no node')
  return node.id
}

export async function openClassAppeal(
  db: Db,
  world: AppLifecycleWorld,
  input: { routeKey: string; nodeId: string; appellantName: string; filedOn: string },
) {
  return await db.transaction((tx) =>
    openAppeal(
      tx,
      world.staff,
      {
        routeKey: input.routeKey,
        parent: { nodeId: input.nodeId },
        filedOn: input.filedOn as CivilDate,
        appellantName: input.appellantName,
      },
      signal,
      at(input.filedOn),
    ),
  )
}
