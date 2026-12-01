import { and, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { boardMeetings, hearings } from '@/db/schema'
import { RecipientRoleSchema } from '@/features/abutters/roles'
import { recordCompletenessVote, setAcceptanceMeeting } from '@/features/boards/acceptance'
import { boardIdOf } from '@/features/boards/townBoards'
import { scheduleHearing } from '@/features/hearings/hearings'
import { prepareReceiptNotices } from '@/features/notices/receiptNotices'
import { hasReceiptNotices } from '@/features/notices/requirementsFor'
import { loadPack } from '@/features/packs/loadPack'
import type { ScenarioBoardCase } from '@/features/packs/schema'
import { issueListWithRecipients, recipient } from '@/test/noticeFixtures'
import { atSuiteTime } from '@/test/packSuite/clock'
import { recordScenarioDeterminations } from '@/test/packSuite/determinations'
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
): Promise<string> {
  const applicationId = await submitScenario(db, world, {
    typeKey: c.typeKey,
    receivedOn: c.receivedOn,
    values: c.values,
  })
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
): Promise<ScheduledBoardCase> {
  const applicationId = await receivedBoardCase(db, world, c)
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
