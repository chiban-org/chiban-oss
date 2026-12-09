import { and, eq, lt, lte, or, type SQL } from 'drizzle-orm'
import { clocks } from '@/db/schema'
import type { CivilDate } from '@/types/civilDate'
import { isPastDue } from './clockDue'

export function dueHasPassedSql(today: CivilDate, now?: Date): SQL {
  const byDate = lt(clocks.currentDue, today)
  if (now === undefined) return byDate
  return or(byDate, and(eq(clocks.currentDue, today), lte(clocks.dueAt, now))) as SQL
}

export function dueHasPassed(
  clock: { currentDue: string | null; dueAt: Date | null },
  today: CivilDate,
  now?: Date,
): boolean {
  if (isPastDue(clock.currentDue, today)) return true
  return (
    now !== undefined &&
    clock.currentDue === today &&
    clock.dueAt !== null &&
    clock.dueAt.getTime() <= now.getTime()
  )
}
