import { AppError, ErrorIds } from '@/constants/errorIds'
import type { CivilDate } from '@/types/civilDate'

export const NO_FIXED_DATE = 'No fixed date'

export function dueOf(clock: { currentDue: string | null }): CivilDate | null {
  return clock.currentDue === null ? null : (clock.currentDue as CivilDate)
}

export function requireDue(clock: { id?: string; currentDue: string | null }): CivilDate {
  if (clock.currentDue === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'A dated clock has no due date', {
      clockId: clock.id,
    })
  }
  return clock.currentDue as CivilDate
}

export function compareDueNullsLast(a: string | null, b: string | null): number {
  if (a === b) return 0
  if (a === null) return 1
  if (b === null) return -1
  return a < b ? -1 : 1
}

export function dueText(
  clock: { currentDue: string | null; targetDue?: string | null },
  format: (date: CivilDate) => string,
): string {
  if (clock.currentDue !== null) return format(clock.currentDue as CivilDate)
  const target = clock.targetDue ?? null
  return target === null
    ? NO_FIXED_DATE
    : `${NO_FIXED_DATE}. Town target ${format(target as CivilDate)}`
}

export function isPastDue(due: string | null, today: string): boolean {
  return due !== null && due < today
}

export interface CountedLength {
  unit: 'days' | 'months' | 'business_days'
  value: number
}

export function countedLengthOf(clock: {
  lengthUnit: string
  lengthValue: number | null
}): CountedLength | null {
  const { lengthUnit: unit, lengthValue: value } = clock
  if (value === null) return null
  return unit === 'days' || unit === 'months' || unit === 'business_days' ? { unit, value } : null
}
