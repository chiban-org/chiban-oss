import { and, asc, desc, eq, gte, inArray, ne } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { boardMeetings, boards, clocks, permitReviewHearings, permitReviews } from '@/db/schema'
import { isRecurring } from '@/features/clocks/recurrenceRule'
import { loadPack } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'

export type ReviewRow = typeof permitReviews.$inferSelect
export type HearingRow = typeof permitReviewHearings.$inferSelect

export function recurringRuleKeys(): string[] {
  return loadPack()
    .rules.filter(isRecurring)
    .map((r) => r.key)
}

export async function latestPeriod(db: Db, applicationId: string, keys: string[]) {
  const [clock] = await db
    .select()
    .from(clocks)
    .where(
      and(
        eq(clocks.applicationId, applicationId),
        inArray(clocks.ruleKey, keys),
        ne(clocks.status, 'superseded'),
      ),
    )
    .orderBy(desc(clocks.createdAt), desc(clocks.id))
    .limit(1)
  return clock ?? null
}

export async function reviewsOf(db: Db, applicationId: string): Promise<ReviewRow[]> {
  return await db
    .select()
    .from(permitReviews)
    .where(eq(permitReviews.applicationId, applicationId))
    .orderBy(asc(permitReviews.reviewedOn), asc(permitReviews.createdAt))
}

export async function hearingOf(db: Db, reviewId: string) {
  const [row] = await db
    .select({ hearing: permitReviewHearings, meeting: boardMeetings })
    .from(permitReviewHearings)
    .innerJoin(boardMeetings, eq(boardMeetings.id, permitReviewHearings.meetingId))
    .where(eq(permitReviewHearings.reviewId, reviewId))
  return row ?? null
}

export async function noticeDueOf(db: Db, applicationId: string, ruleKey: string | null) {
  if (ruleKey === null) return null
  const [clock] = await db
    .select({ due: clocks.currentDue })
    .from(clocks)
    .where(
      and(
        eq(clocks.applicationId, applicationId),
        eq(clocks.ruleKey, ruleKey),
        ne(clocks.status, 'superseded'),
      ),
    )
    .orderBy(desc(clocks.createdAt), desc(clocks.id))
    .limit(1)
  return (clock?.due ?? null) as CivilDate | null
}

export async function meetingsFrom(db: Db, boardKind: string | null, from: CivilDate) {
  if (boardKind === null) return []
  const rows = await db
    .select({ id: boardMeetings.id, date: boardMeetings.meetingDate })
    .from(boardMeetings)
    .innerJoin(boards, eq(boards.id, boardMeetings.boardId))
    .where(
      and(
        eq(boards.kind, boardKind),
        eq(boardMeetings.status, 'scheduled'),
        gte(boardMeetings.meetingDate, from),
      ),
    )
    .orderBy(asc(boardMeetings.meetingDate))
  return rows.map((r) => ({ id: r.id, date: r.date as CivilDate }))
}
