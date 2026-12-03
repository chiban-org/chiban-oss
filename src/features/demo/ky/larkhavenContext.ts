import { and, eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { boardMeetings } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { scheduleMeeting } from '@/features/boards/meetings'
import { boardIdOf } from '@/features/boards/townBoards'
import { actorFor, type Cast, must } from '@/features/demo/seedPermitSupport'
import { packHolidayCalendar } from '@/features/packs/holidays'
import type { ObjectStore } from '@/features/storage/objectStore'
import { addDays, type CivilDate, dayOfWeek } from '@/types/civilDate'

export interface LarkhavenContext {
  db: Db
  signal: AbortSignal
  store: ObjectStore
  now: Date
  today: CivilDate
  cast: Cast
  custodian: Actor
  officer: Actor
}

const DAYS_PER_WEEK = 7
const DAYS_IN_LEGISLATIVE_WINDOW = 90

export const MEETINGS = {
  planning_commission: { weekday: 2, weeks: [-12, -8, -6, -4, -2, 2, 4] },
  board_of_adjustment: { weekday: 4, weeks: [-10, -7, -3, 2, 5] },
  code_enforcement_board: { weekday: 3, weeks: [2, 6] },
} as const

export type LarkhavenBoard = keyof typeof MEETINGS

export function day(ctx: LarkhavenContext, offset: number): CivilDate {
  return addDays(ctx.today, offset)
}

function isOpenDay(date: CivilDate): boolean {
  const weekday = dayOfWeek(date)
  return weekday >= 1 && weekday <= 5 && !packHolidayCalendar().isHoliday(date)
}

export function weekdayOnOrBefore(date: CivilDate): CivilDate {
  let candidate = date
  while (!isOpenDay(candidate)) candidate = addDays(candidate, -1)
  return candidate
}

export function businessDaysBefore(date: CivilDate, count: number): CivilDate {
  let candidate = date
  for (let counted = 0; counted < count; counted += 1) {
    candidate = weekdayOnOrBefore(addDays(candidate, -1))
  }
  return candidate
}

export function voteDayOnOrBefore(date: CivilDate): CivilDate {
  let candidate = weekdayOnOrBefore(date)
  while (!isOpenDay(addDays(candidate, DAYS_IN_LEGISLATIVE_WINDOW))) {
    candidate = weekdayOnOrBefore(addDays(candidate, -1))
  }
  return candidate
}

export function meetingDay(
  ctx: LarkhavenContext,
  schedule: { weekday: number },
  weeks: number,
): CivilDate {
  const sinceMeetingDay = (dayOfWeek(ctx.today) - schedule.weekday + DAYS_PER_WEEK) % DAYS_PER_WEEK
  return addDays(ctx.today, weeks * DAYS_PER_WEEK - sinceMeetingDay)
}

export function noonOf(date: CivilDate): Date {
  return new Date(`${date}T16:00:00Z`)
}

export const MEETING_PLACE = 'Larkhaven City Hall, council chamber'

async function findMeeting(db: Db, board: LarkhavenBoard, date: CivilDate) {
  const [row] = await db
    .select({ id: boardMeetings.id })
    .from(boardMeetings)
    .where(
      and(
        eq(boardMeetings.boardId, await boardIdOf(db, board)),
        eq(boardMeetings.meetingDate, date),
      ),
    )
  return row?.id ?? null
}

export async function meetingOn(
  ctx: LarkhavenContext,
  board: LarkhavenBoard,
  date: CivilDate,
): Promise<string> {
  const existing = await findMeeting(ctx.db, board, date)
  if (existing !== null) return existing
  const scheduled = must(
    await scheduleMeeting(
      ctx.db,
      ctx.cast.staff,
      {
        boardId: await boardIdOf(ctx.db, board),
        meetingDate: date,
        kind: 'regular',
        location: MEETING_PLACE,
      },
      ctx.signal,
    ),
    `meeting ${board} ${date}`,
  )
  return scheduled.meetingId
}

export async function larkhavenContext(
  db: Db,
  input: { signal: AbortSignal; store: ObjectStore; now: Date; today: CivilDate },
): Promise<LarkhavenContext> {
  const { signal } = input
  const staff = await actorFor(db, 'staff', signal)
  return {
    db,
    ...input,
    cast: {
      admin: await actorFor(db, 'admin', signal),
      staff,
      applicant: await actorFor(db, 'applicant', signal),
    },
    custodian: await actorFor(db, 'records', signal),
    officer: await actorFor(db, 'official', signal),
  }
}
