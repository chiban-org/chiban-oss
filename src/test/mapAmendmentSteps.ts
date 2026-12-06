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
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { markHearingHeld, markProperlyNoticed, scheduleHearing } from '@/features/hearings/hearings'
import { sweepLifecycleOutcomes } from '@/features/lifecycle/runner/sweep'
import { recordPropertyLocation } from '@/features/notices/propertyLocation'
import { markOverdue } from '@/jobs/clocksDaily'
import { submitBoardApplication } from '@/test/boardFixtures'
import type { MapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import { landBoardMeeting, landBoardMeetingOn } from '@/test/mapAmendmentMeetings'
import { recommendMove, tieVote, transmitOn } from '@/test/mapAmendmentMoves'
import { issueListWithRecipients, proveEverything, recipient } from '@/test/noticeFixtures'
import { XX_MA_TYPE_KEY } from '@/test/packs/xx/mapAmendmentRules'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate

export const at = (date: string) => new Date(`${date}T16:00:00Z`)

export { landBoardMeeting, landBoardMeetingOn }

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
    .where(and(clocksOfApplication(applicationId), eq(clocks.ruleKey, ruleKey)))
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
    .where(and(clocksOfApplication(applicationId), eq(clocks.ruleKey, ruleKey)))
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

function outcomeOf(result: 'approve' | 'approve_with_conditions' | 'disapprove') {
  if (result === 'approve') return 'approved'
  return result === 'approve_with_conditions' ? 'approved_with_conditions' : 'denied'
}

export async function recommend(
  db: Db,
  world: MapAmendmentWorld,
  applicationId: string,
  hearingId: string,
  options: RecommendOptions = {},
): Promise<void> {
  const result = options.result ?? 'approve'
  const made =
    result === 'tie'
      ? await tieVote(
          db,
          world,
          applicationId,
          hearingId,
          options.votedOn ?? '2027-03-10',
          options.votedOn === undefined
            ? undefined
            : await landBoardMeetingOn(db, world, options.votedOn),
        )
      : await recommendMove(db, world, applicationId, hearingId, {
          outcome: outcomeOf(result),
          conditions: options.conditions ?? [],
          ...(options.votedOn === undefined ? {} : { votedOn: options.votedOn }),
        })
  if (!made.ok) throw new AppError(ErrorIds.DB_INVARIANT, `recommend: ${made.error}`)
}

export async function transmit(
  db: Db,
  world: MapAmendmentWorld,
  applicationId: string,
  transmittedOn = '2027-03-20',
): Promise<void> {
  const made = await transmitOn(db, world, applicationId, transmittedOn)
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
    await fireAutomaticOutcomes(tx, d(today), signal)
    return await sweepLifecycleOutcomes(tx, d(today), signal, at(today))
  })
}
