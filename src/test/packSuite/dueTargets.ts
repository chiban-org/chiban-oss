import type { ClockRule, StatePack } from '@/features/packs/schema'
import { addDays, addMonthsClamped, type CivilDate, dayOfWeek } from '@/types/civilDate'

export const PLAIN_TARGETS: readonly CivilDate[] = [
  '2027-01-09' as CivilDate,
  '2027-01-10' as CivilDate,
  '2027-01-13' as CivilDate,
]

export function dueTargets(pack: StatePack, year: number): CivilDate[] {
  const weekdayHolidays = pack
    .holidays(year)
    .map((holiday) => holiday.date)
    .filter((date) => dayOfWeek(date) >= 1 && dayOfWeek(date) <= 5)
  return [...new Set([...weekdayHolidays, ...PLAIN_TARGETS])].sort()
}

export function startFor(
  rule: ClockRule,
  lengthValue: number,
  unit: 'days' | 'months' | 'business_days',
  target: CivilDate,
): CivilDate {
  const signed = rule.direction === 'after' ? -lengthValue : lengthValue
  return unit === 'months' ? addMonthsClamped(target, signed) : addDays(target, signed)
}
