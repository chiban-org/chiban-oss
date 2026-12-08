import { rollToOpenDay, stepBusinessDays } from '@/features/clocks/computeDue'
import type { HolidayCalendar } from '@/features/clocks/holidayCalendar'
import { localToUtc, utcToLocal } from '@/features/inspections/zonedTime'
import type { ClockRule, CountingPolicy } from '@/features/packs/schema'
import { addDays, type CivilDate, compareCivil } from '@/types/civilDate'

export type StartMomentRule = Partial<
  Pick<ClockRule, 'cutoff' | 'deliveryOffset' | 'startAt' | 'length'>
>

export interface StartMomentInput {
  at: Date | null
  on: CivilDate
  method: string | null
}

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/

export function timeOfDay(text: string): number | null {
  const match = TIME.exec(text.trim())
  if (match === null) return null
  return Number(match[1]) * 60 + Number(match[2])
}

function afterCutoff(rule: StartMomentRule, at: Date | null, on: CivilDate, tz: string): boolean {
  if (rule.cutoff === undefined || at === null) return false
  const local = utcToLocal(at, tz)
  return compareCivil(local.date, on) === 1 || local.minute >= rule.cutoff.minute
}

function offsetDaysOf(rule: StartMomentRule, method: string | null): number {
  const days = rule.deliveryOffset?.days
  if (days === undefined || method === null) return 0
  const entry = Object.entries(days).find(([m]) => m === method)
  return entry?.[1] ?? 0
}

export function startMoment(
  input: StartMomentInput,
  rule: StartMomentRule,
  timeZone: string,
  counting: CountingPolicy,
  holidays: HolidayCalendar,
): { startDate: CivilDate; startAt: Date | null } {
  let startDate = input.on
  if (afterCutoff(rule, input.at, input.on, timeZone)) {
    startDate = rollToOpenDay(addDays(input.on, 1), 1, holidays)
  }
  const offset = offsetDaysOf(rule, input.method)
  if (offset > 0) {
    startDate =
      rule.deliveryOffset?.unit === 'business_days'
        ? stepBusinessDays(startDate, offset, 1, holidays, counting)
        : addDays(startDate, offset)
  }
  const startAt = rule.length?.unit === 'hours' ? input.at : null
  return { startDate, startAt }
}

const HOUR_MS = 60 * 60 * 1000

export function hoursDue(
  start: { at: Date | null; on: CivilDate },
  hours: number,
  timeZone: string,
  direction: ClockRule['direction'],
): { startAt: Date; dueAt: Date; due: CivilDate } {
  const startAt = start.at ?? localToUtc(start.on, 0, timeZone)
  const step = direction === 'after' ? 1 : -1
  const dueAt = new Date(startAt.getTime() + step * hours * HOUR_MS)
  return { startAt, dueAt, due: utcToLocal(dueAt, timeZone).date }
}

export function hoursCounting(
  startAt: Date,
  hours: number,
  timeZone: string,
  direction: ClockRule['direction'],
): string {
  const local = utcToLocal(startAt, timeZone)
  const hh = String(Math.floor(local.minute / 60)).padStart(2, '0')
  const mm = String(local.minute % 60).padStart(2, '0')
  return `${String(hours)} hours ${direction} ${local.date} ${hh}:${mm}, counted straight through. Weekends and holidays count, and the time does not move.`
}
