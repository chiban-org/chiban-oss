import { and, asc, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import {
  appealNodes,
  applications,
  boardMeetings,
  boards,
  clocks,
  type DecisionCondition,
  documents,
  hearings,
} from '@/db/schema'
import { fireAutomaticOutcomes } from '@/features/applications/operationOfLaw'
import { markComplete } from '@/features/building/completeness'
import { markHearingHeld, markProperlyNoticed, scheduleHearing } from '@/features/hearings/hearings'
import { recordRecommendation } from '@/features/mapAmendments/recordRecommendation'
import { recordTransmittal } from '@/features/mapAmendments/transmittal'
import { recordPropertyLocation } from '@/features/notices/propertyLocation'
import { markOverdue } from '@/jobs/clocksDaily'
import { scheduleMeetings, submitBoardApplication } from '@/test/boardFixtures'
import type { MapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { issueListWithRecipients, proveEverything, recipient } from '@/test/noticeFixtures'
import { XX_MA_TYPE_KEY } from '@/test/packs/xx/mapAmendmentRules'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate

export const at = (date: string) => new Date(`${date}T16:00:00Z`)

export async function landBoardMeeting(db: Db, date: string): Promise<string> {
  const [row] = await db
    .select({ id: boardMeetings.id })
    .from(boardMeetings)
    .innerJoin(boards, eq(boards.id, boardMeetings.boardId))
    .where(and(eq(boards.kind, 'land_board'), eq(boardMeetings.meetingDate, date)))
  if (row === undefined) throw new AppError(ErrorIds.DB_INVARIANT, `no land board meeting ${date}`)
  return row.id
}

export async function landBoardMeetingOn(
  db: Db,
  world: MapAmendmentWorld,
  date: string,
): Promise<string> {
  const [row] = await db
    .select({ id: boardMeetings.id })
    .from(boardMeetings)
    .innerJoin(boards, eq(boards.id, boardMeetings.boardId))
    .where(and(eq(boards.kind, 'land_board'), eq(boardMeetings.meetingDate, date)))
  if (row !== undefined) return row.id
  await scheduleMeetings(db, world.staff, 'planning', [date])
  return await landBoardMeeting(db, date)
}

export async function completedMapAmendment(
  db: Db,
  world: MapAmendmentWorld,
  completedDate = '2027-01-14',
  withLocation = true,
): Promise<string> {
  const applicationId = await submitBoardApplication(db, world, XX_MA_TYPE_KEY, '2027-01-04')
  if (withLocation) {
    await recordPropertyLocation(
      db,
      world.staff,
      {
        applicationId,
        geographicDescription: null,
        crossStreets: 'Mill Street and Ferry Road',
        atIntersection: false,
      },
      signal,
    )
  }
  await issueListWithRecipients(db, world, applicationId, [recipient(1)], '2027-01-04')
  const done = await markComplete(
    db,
    world.staff,
    { applicationId, completedDate: d(completedDate) },
    signal,
    at(completedDate),
  )
  if (!done.ok) throw new AppError(ErrorIds.DB_INVARIANT, `complete: ${JSON.stringify(done.error)}`)
  return applicationId
}

export async function scheduledCommissionHearing(
  db: Db,
  world: MapAmendmentWorld,
  applicationId: string,
  date = '2027-03-10',
): Promise<{ hearingId: string; meetingId: string; noticeSetId: string }> {
  const meetingId = await landBoardMeeting(db, date)
  const made = await scheduleHearing(
    db,
    world.staff,
    { applicationId, meetingId, kind: 'public_hearing' },
    signal,
  )
  if (!made.ok) throw new AppError(ErrorIds.DB_INVARIANT, `schedule: ${JSON.stringify(made.error)}`)
  const [row] = await db.select().from(hearings).where(eq(hearings.id, made.value.hearingId))
  return { hearingId: made.value.hearingId, meetingId, noticeSetId: row?.noticeSetId ?? '' }
}

export async function heldCommissionHearing(
  db: Db,
  world: MapAmendmentWorld,
  applicationId: string,
  date = '2027-03-10',
): Promise<{ hearingId: string; meetingId: string }> {
  const hearing = await scheduledCommissionHearing(db, world, applicationId, date)
  await proveEverything(db, world, applicationId, hearing.noticeSetId, d('2027-02-20'), at(date))
  const noticed = await markProperlyNoticed(db, world.staff, hearing.hearingId, signal, at(date))
  if (!noticed.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'not noticed')
  const held = await markHearingHeld(
    db,
    world.staff,
    { hearingId: hearing.hearingId, heldOn: d(date) },
    signal,
    at(date),
  )
  if (!held.ok) throw new AppError(ErrorIds.DB_INVARIANT, `held: ${held.error}`)
  return { hearingId: hearing.hearingId, meetingId: hearing.meetingId }
}

export async function clockRows(db: Db, applicationId: string, ruleKey: string) {
  const rows = await db
    .select()
    .from(clocks)
    .where(and(eq(clocks.applicationId, applicationId), eq(clocks.ruleKey, ruleKey)))
    .orderBy(asc(clocks.createdAt))
  return rows.map((c) => ({
    startDate: c.startDate,
    currentDue: c.currentDue,
    status: c.status,
    metOn: c.metOn,
  }))
}

export async function clockStatus(db: Db, applicationId: string, ruleKey: string) {
  const rows = await clockRows(db, applicationId, ruleKey)
  const last = rows.at(-1)
  return last === undefined ? null : { status: last.status, metOn: last.metOn }
}

export async function clockIdOf(db: Db, applicationId: string, ruleKey: string): Promise<string> {
  const [row] = await db
    .select({ id: clocks.id })
    .from(clocks)
    .where(and(eq(clocks.applicationId, applicationId), eq(clocks.ruleKey, ruleKey)))
  if (row === undefined) throw new AppError(ErrorIds.DB_INVARIANT, `no clock ${ruleKey}`)
  return row.id
}

export async function applicationDocument(
  db: Db,
  applicationId: string,
  title = 'Written consent',
): Promise<string> {
  const [doc] = await db
    .insert(documents)
    .values({
      recordKind: 'application',
      recordId: applicationId,
      title,
      docKind: 'attachment',
      createdByKind: 'system',
    })
    .returning({ id: documents.id })
  return doc?.id ?? ''
}

export interface RecommendOptions {
  result?: 'approve' | 'approve_with_conditions' | 'disapprove' | 'tie'
  conditions?: DecisionCondition[]
  votedOn?: string
}

export async function recommend(
  db: Db,
  world: MapAmendmentWorld,
  applicationId: string,
  hearingId: string,
  options: RecommendOptions = {},
): Promise<void> {
  const result = options.result ?? 'approve'
  const votedOn = options.votedOn ?? '2027-03-10'
  const made = await recordRecommendation(
    db,
    world.staff,
    {
      applicationId,
      result,
      hearingId,
      ...(options.votedOn === undefined
        ? {}
        : { meetingId: await landBoardMeetingOn(db, world, options.votedOn) }),
      votedOn: d(votedOn),
      conditions: options.conditions ?? [],
      findings: 'Findings.',
      planFinding:
        result === 'approve' || result === 'approve_with_conditions' ? 'agrees_with_plan' : null,
      evidenceSummary: 'Evidence.',
      votes:
        result === 'tie'
          ? { for: 3, against: 3, abstain: 0, members: [] }
          : { for: 4, against: 2, abstain: 0, members: [] },
    },
    signal,
    at(votedOn),
  )
  if (!made.ok) throw new AppError(ErrorIds.DB_INVARIANT, `recommend: ${made.error}`)
}

export async function transmit(
  db: Db,
  world: MapAmendmentWorld,
  applicationId: string,
  transmittedOn = '2027-03-20',
): Promise<void> {
  const made = await recordTransmittal(
    db,
    world.staff,
    { applicationId, transmittedOn: d(transmittedOn) },
    signal,
    at(transmittedOn),
  )
  if (!made.ok) throw new AppError(ErrorIds.DB_INVARIANT, `transmit: ${made.error}`)
}

export async function applicationRow(db: Db, applicationId: string) {
  const [row] = await db.select().from(applications).where(eq(applications.id, applicationId))
  if (row === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no application')
  return row
}

export async function nodesOf(db: Db, applicationId: string) {
  const rows = await db
    .select()
    .from(appealNodes)
    .where(eq(appealNodes.applicationId, applicationId))
    .orderBy(asc(appealNodes.occurredOn))
  return rows.map((n) => ({ kind: n.kind, occurredOn: n.occurredOn, outcome: n.outcome }))
}

export async function runDaily(db: Db, today: string) {
  return await db.transaction(async (tx) => {
    await markOverdue(tx, d(today))
    return await fireAutomaticOutcomes(tx, d(today), signal)
  })
}
