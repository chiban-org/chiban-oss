import { asc, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import {
  appealNodes,
  boardDecisions,
  boardMeetings,
  clocks,
  permitReviewHearings,
  permitReviews,
} from '@/db/schema'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import type { StatePack } from '@/features/packs/schema'
import { recordReviewBoardResult } from '@/features/permitReview/boardResult'
import { recordReviewHearingNotice, scheduleReviewHearing } from '@/features/permitReview/hearing'
import { recordCompliantReview, recordNonCompliantReview } from '@/features/permitReview/reviews'
import { type BoardWorld, boardIdSql } from '@/test/boardFixtures'
import type { TestDb } from '@/test/db'
import { XX_REVIEW_NOTICE_KEY } from '@/test/packs/xx/permitReview'
import {
  evidence,
  issuedPermit,
  nonCompliant,
  openClockId,
  REVIEW_NOW,
  setupReviewWorld,
} from '@/test/permitReviewFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate

interface HearingContext {
  db: Db
  world: BoardWorld
  m0511: string
  m0525: string
  planning: string
}

let current: HearingContext | null = null

function context(): HearingContext {
  if (current === null) throw new AppError(ErrorIds.DB_INVARIANT, 'setupHearingWorld has not run')
  return current
}

export const REVIEWED_ON = '2028-02-22'
export const HEARING_0511 = '2028-05-11'
export const HEARING_0525 = '2028-05-25'

async function appealsMeeting(db: Db, date: string): Promise<string> {
  const [row] = await db
    .select({ id: boardMeetings.id })
    .from(boardMeetings)
    .where(eq(boardMeetings.meetingDate, date))
  return row?.id ?? ''
}

async function planningMeeting(db: Db): Promise<string> {
  const [row] = await db
    .select({ id: boardMeetings.id })
    .from(boardMeetings)
    .where(eq(boardMeetings.boardId, boardIdSql('planning')))
    .orderBy(asc(boardMeetings.meetingDate))
    .limit(1)
  return row?.id ?? ''
}

export async function setupHearingWorld(handle: TestDb, pack?: StatePack): Promise<BoardWorld> {
  const world = await setupReviewWorld(handle, {
    zbaMeetings: [HEARING_0511, HEARING_0525],
    ...(pack === undefined ? {} : { pack }),
  })
  current = {
    db: handle.db,
    world,
    m0511: await appealsMeeting(handle.db, HEARING_0511),
    m0525: await appealsMeeting(handle.db, HEARING_0525),
    planning: await planningMeeting(handle.db),
  }
  return world
}

export const MEETINGS = {
  get m0511() {
    return context().m0511
  },
  get m0525() {
    return context().m0525
  },
  get planning() {
    return context().planning
  },
}

function failed(step: string, error: unknown): never {
  throw new AppError(ErrorIds.DB_INVARIANT, `${step} failed: ${JSON.stringify(error)}`)
}

export async function nonCompliantReview(): Promise<string> {
  const { db, world } = context()
  const id = await issuedPermit(d('2027-03-15'))
  const recorded = await recordNonCompliantReview(
    db,
    world.staff,
    nonCompliant(id, await openClockId(id)),
    signal,
    REVIEW_NOW,
  )
  if (!recorded.ok) return failed('non-compliant review', recorded.error)
  return recorded.value.reviewId
}

export async function compliantReview(): Promise<string> {
  const { db, world } = context()
  const id = await issuedPermit(d('2027-03-15'))
  const recorded = await recordCompliantReview(
    db,
    world.staff,
    { applicationId: id, expectedClockId: await openClockId(id), reviewedOn: d(REVIEWED_ON) },
    signal,
    REVIEW_NOW,
  )
  if (!recorded.ok) return failed('compliant review', recorded.error)
  return recorded.value.reviewId
}

export async function scheduledReview(meetingId: string): Promise<string> {
  const { db, world } = context()
  const reviewId = await nonCompliantReview()
  const scheduled = await scheduleReviewHearing(
    db,
    world.staff,
    { reviewId, meetingId },
    signal,
    REVIEW_NOW,
  )
  if (!scheduled.ok) return failed('schedule', scheduled.error)
  return reviewId
}

export async function expectedHearing(reviewId: string) {
  const row = await hearingRow(reviewId)
  return {
    expectedMeetingId: row?.meetingId ?? '',
    expectedNoticeClockId: row?.noticeClockId ?? null,
  }
}

export async function scheduledWithNotice(meetingId: string, sentOn: CivilDate): Promise<string> {
  const { db, world } = context()
  const reviewId = await scheduledReview(meetingId)
  const noticed = await recordReviewHearingNotice(
    db,
    world.staff,
    { reviewId, sentOn, documentId: evidence(), ...(await expectedHearing(reviewId)) },
    signal,
    REVIEW_NOW,
  )
  if (!noticed.ok) return failed('notice', noticed.error)
  return reviewId
}

export async function noticedReview(): Promise<string> {
  return await scheduledWithNotice(context().m0511, d('2028-05-01'))
}

export interface ResultOverrides {
  decidedOn?: string
  reportTrue?: boolean
  noStepsTaken?: boolean
  authorizesRevocation?: boolean
  findings?: string
}

export function result(reviewId: string, overrides: ResultOverrides = {}) {
  return {
    reviewId,
    decidedOn: d(overrides.decidedOn ?? HEARING_0511),
    reportTrue: overrides.reportTrue ?? true,
    noStepsTaken: overrides.noStepsTaken ?? true,
    authorizesRevocation: overrides.authorizesRevocation ?? true,
    findings: overrides.findings ?? 'The report is true and the owner took no steps to comply.',
  }
}

async function boardResultOf(reviewId: string, overrides: ResultOverrides): Promise<string> {
  const { db, world } = context()
  const recorded = await recordReviewBoardResult(
    db,
    world.staff,
    result(reviewId, overrides),
    signal,
    REVIEW_NOW,
  )
  if (!recorded.ok) return failed('board result', recorded.error)
  return reviewId
}

export async function authorizedReview(): Promise<string> {
  return await boardResultOf(await noticedReview(), {})
}

export async function survivedReview(): Promise<string> {
  return await boardResultOf(await noticedReview(), {
    noStepsTaken: false,
    authorizesRevocation: false,
  })
}

export async function appOfReview(reviewId: string): Promise<string> {
  const { db } = context()
  const [row] = await db.select().from(permitReviews).where(eq(permitReviews.id, reviewId))
  return row?.applicationId ?? ''
}

export async function hearingRow(reviewId: string) {
  const { db } = context()
  const [row] = await db
    .select()
    .from(permitReviewHearings)
    .where(eq(permitReviewHearings.reviewId, reviewId))
  return row
}

export async function noticeClocks(reviewId: string) {
  const { db } = context()
  const applicationId = await appOfReview(reviewId)
  const rows = await db
    .select()
    .from(clocks)
    .where(clocksOfApplication(applicationId))
    .orderBy(asc(clocks.createdAt))
  return rows.filter((c) => c.ruleKey === XX_REVIEW_NOTICE_KEY)
}

export async function appealNodeCount(applicationId: string): Promise<number> {
  const { db } = context()
  const rows = await db
    .select()
    .from(appealNodes)
    .where(eq(appealNodes.applicationId, applicationId))
  return rows.length
}

export async function boardDecisionCount(applicationId: string): Promise<number> {
  const { db } = context()
  const rows = await db
    .select()
    .from(boardDecisions)
    .where(eq(boardDecisions.applicationId, applicationId))
  return rows.length
}
