const UNIQUE_VIOLATION = '23505'

export const ACTIVE_DAY_INDEX = 'office_closures_active_day_uq'
export const ACTIVE_HOLIDAY_INDEX = 'office_closures_active_holiday_uq'
export const ACTIVE_LEGAL_DAY_INDEX = 'office_closures_active_legal_day_uq'
export const ACTIVE_BOOKING_HOLIDAY_INDEX = 'office_closures_active_booking_holiday_uq'

function field(e: unknown, name: 'code' | 'constraint'): string | undefined {
  if (typeof e !== 'object' || e === null) return undefined
  const direct = (e as Record<string, unknown>)[name]
  if (typeof direct === 'string') return direct
  const cause = (e as { cause?: unknown }).cause
  return cause === undefined ? undefined : field(cause, name)
}

export function isUniqueClash(e: unknown, constraint: string): boolean {
  return field(e, 'code') === UNIQUE_VIOLATION && field(e, 'constraint') === constraint
}
