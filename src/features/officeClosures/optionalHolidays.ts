import { activePack } from '@/features/packs/registry'
import type { PackHoliday } from '@/features/packs/schema'
import { type CivilDate, civilYear } from '@/types/civilDate'

export type OptionalHoliday = Extract<PackHoliday, { status: 'office_may_close' }>

function isOptional(holiday: PackHoliday): holiday is OptionalHoliday {
  return holiday.status === 'office_may_close'
}

export function optionalHolidaysAround(today: CivilDate): OptionalHoliday[] {
  const year = civilYear(today)
  return [...activePack().holidays(year), ...activePack().holidays(year + 1)].filter(isOptional)
}

export function isOptionalHoliday(holidayKey: string, today: CivilDate): boolean {
  return optionalHolidaysAround(today).some((holiday) => holiday.key === holidayKey)
}
