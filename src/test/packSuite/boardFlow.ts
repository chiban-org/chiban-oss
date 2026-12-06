import { and, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { boardMeetings, hearings } from '@/db/schema'
import { RecipientRoleSchema } from '@/features/abutters/roles'
import { recordCompletenessVote, setAcceptanceMeeting } from '@/features/boards/acceptance'
import { boardIdOf } from '@/features/boards/townBoards'
import { recordDecision } from '@/features/decisions/recordDecision'
import { markHearingHeld, markProperlyNoticed, scheduleHearing } from '@/features/hearings/hearings'
import { prepareReceiptNotices } from '@/features/notices/receiptNotices'
import { hasReceiptNotices } from '@/features/notices/requirementsFor'
import { loadPack } from '@/features/packs/loadPack'
import type { ScenarioBoardCase, ScenarioDecisionCase } from '@/features/packs/schema'
import { FIXTURE_VOTES } from '@/test/hearingFixtures'
import { issueListWithRecipients, proveEverything, recipient } from '@/test/noticeFixtures'
import { atSuiteTime } from '@/test/packSuite/clock'
import { recordScenarioDeterminations } from '@/test/packSuite/determinations'
import { determineAndIssueResolved, type ResolvedSource } from '@/test/packSuite/resolvedRecipients'
import {
  applicationTypeClassification,
  type SuiteWorld,
  submitScenario,
} from '@/test/packSuite/world'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

export interface ScheduledBoardCase {
  readonly applicationId: string
  readonly hearingId: string
  readonly noticeSetId: string
  readonly receiptSetId: string | null
}

export async function receivedBoardCase(
  db: Db,
  world: SuiteWorld,
  c: ScenarioBoardCase,
  resolved: ResolvedSource | null = null,
): Promise<string> {
  const applicationId = await submitScenario(db, world, {
    typeKey: c.typeKey,
    receivedOn: c.receivedOn,
    values: c.values,
  })
  if (resolved !== null) {
    await determineAndIssueResolved(db, world, applicationId, c, resolved)
    return applicationId
  }
  await recordScenarioDeterminations(db, world, applicationId, c.determinations, c.receivedOn)
  await issueListWithRecipients(
    db,
    world,
    applicationId,
    c.recipients.map((fixture, index) => ({
      ...recipient(
        index + 1,
        fixture.roles.map((role) => RecipientRoleSchema.parse(role)),
      ),
      name: fixture.name,
    })),
    c.receivedOn,
  )
  return applicationId
}

async function classificationOf(db: Db, typeKey: string) {
  const key = await applicationTypeClassification(db, typeKey)
  const classification = loadPack().classifications.find((candidate) => candidate.key === key)
  if (classification === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, `no classification for ${typeKey}`)
  }
  if (classification.boardKind === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, `${typeKey} has no board`)
  }
  return { ...classification, boardKind: classification.boardKind }
}

async function meetingOn(db: Db, boardKind: Parameters<typeof boardIdOf>[1], on: CivilDate) {
  const [meeting] = await db
    .select({ id: boardMeetings.id })
    .from(boardMeetings)
    .where(
      and(
        eq(boardMeetings.meetingDate, on),
        eq(boardMeetings.boardId, await boardIdOf(db, boardKind)),
      ),
    )
  if (meeting === undefined) throw new AppError(ErrorIds.DB_INVARIANT, `no meeting on ${on}`)
  return meeting.id
}

export async function scheduledBoardCase(
  db: Db,
  world: SuiteWorld,
  c: ScenarioBoardCase,
  resolved: ResolvedSource | null = null,
): Promise<ScheduledBoardCase> {
  const applicationId = await receivedBoardCase(db, world, c, resolved)
  const classification = await classificationOf(db, c.typeKey)
  atSuiteTime(c.receivedOn)
  let receiptSetId: string | null = null
  if (hasReceiptNotices(classification)) {
    const prepared = await prepareReceiptNotices(db, world.staff, { applicationId }, signal)
    if (!prepared.ok) {
      throw new AppError(ErrorIds.DB_INVARIANT, `receipt: ${JSON.stringify(prepared.error)}`)
    }
    receiptSetId = prepared.value.noticeSetId
  }
  if (c.acceptanceOn !== null) {
    const meetingId = await meetingOn(db, classification.boardKind, c.acceptanceOn)
    const set = await setAcceptanceMeeting(db, world.staff, { applicationId, meetingId }, signal)
    if (!set.ok)
      throw new AppError(ErrorIds.DB_INVARIANT, `acceptance: ${JSON.stringify(set.error)}`)
    const voted = await recordCompletenessVote(
      db,
      world.staff,
      { applicationId, meetingId, votedOn: c.acceptanceOn, outcome: 'accepted' },
      signal,
      atSuiteTime(c.acceptanceOn),
    )
    if (!voted.ok) throw new AppError(ErrorIds.DB_INVARIANT, `vote: ${JSON.stringify(voted.error)}`)
  }
  const scheduled = await scheduleHearing(
    db,
    world.staff,
    {
      applicationId,
      meetingId: await meetingOn(db, classification.boardKind, c.hearing.meetingOn),
      kind: c.hearing.kind,
    },
    signal,
  )
  if (!scheduled.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, `schedule: ${JSON.stringify(scheduled.error)}`)
  }
  const [hearing] = await db
    .select({ noticeSetId: hearings.noticeSetId })
    .from(hearings)
    .where(eq(hearings.id, scheduled.value.hearingId))
  if (hearing === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no hearing row')
  return {
    applicationId,
    hearingId: scheduled.value.hearingId,
    noticeSetId: hearing.noticeSetId,
    receiptSetId,
  }
}

export interface DecidedBoardCase extends ScheduledBoardCase {
  readonly decisionId: string
}

const NOTICE_PROOF_EFFECTIVE_ON = '2027-03-30' as CivilDate

export interface HeldBoardCase extends ScheduledBoardCase {
  readonly heldOn: CivilDate
  readonly now: Date
}

export async function heldBoardCase(
  db: Db,
  world: SuiteWorld,
  c: ScenarioDecisionCase,
): Promise<HeldBoardCase> {
  const scheduled = await scheduledBoardCase(db, world, c.board)
  const heldOn = c.board.hearing.meetingOn
  const now = atSuiteTime(heldOn)
  await proveEverything(
    db,
    world,
    scheduled.applicationId,
    scheduled.noticeSetId,
    c.noticeProvedOn ?? NOTICE_PROOF_EFFECTIVE_ON,
    now,
  )
  const noticed = await markProperlyNoticed(db, world.staff, scheduled.hearingId, signal, now)
  if (!noticed.ok) throw new AppError(ErrorIds.DB_INVARIANT, `noticed: ${JSON.stringify(noticed)}`)
  const held = await markHearingHeld(
    db,
    world.staff,
    { hearingId: scheduled.hearingId, heldOn },
    signal,
    now,
  )
  if (!held.ok) throw new AppError(ErrorIds.DB_INVARIANT, `held: ${JSON.stringify(held)}`)
  return { ...scheduled, heldOn, now }
}

export async function decidedBoardCase(
  db: Db,
  world: SuiteWorld,
  c: ScenarioDecisionCase,
): Promise<DecidedBoardCase> {
  const { heldOn, now, ...scheduled } = await heldBoardCase(db, world, c)
  const decided = await recordDecision(
    db,
    world.staff,
    {
      applicationId: scheduled.applicationId,
      hearingId: scheduled.hearingId,
      votedOn: heldOn,
      outcome: c.outcome,
      motion: 'Move to act as presented.',
      votes: FIXTURE_VOTES,
      findings: 'The proposal meets each criterion of the ordinance.',
      finalMunicipalApproval: c.finalMunicipalApproval,
      ...(c.significant === null ? {} : { significant: c.significant }),
      ...(c.outcome === 'denied'
        ? { reasonsForDisapproval: 'The hardship criterion is not met.' }
        : {}),
    },
    signal,
    now,
  )
  if (!decided.ok)
    throw new AppError(ErrorIds.DB_INVARIANT, `decision: ${JSON.stringify(decided.error)}`)
  return { ...scheduled, decisionId: decided.value.decisionId }
}
