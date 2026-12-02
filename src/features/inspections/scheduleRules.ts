import type { DbOrTx } from '@/db/client'
import { getInspectionSettings } from '@/features/inspections/inspectionSettings'
import type { InspectionSettingsBody } from '@/features/inspections/settingsSchema'
import { schedulingDates, slotStarts } from '@/features/inspections/slots'
import { localToUtc, utcToLocal } from '@/features/inspections/zonedTime'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { getTownSettings } from '@/features/town/settings'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'

export const MIN_OFF_GRID_REASON = 10
const MINUTES_PER_DAY = 1440

export interface ScheduleInput {
  inspectionId: string
  inspectorUserId: string
  date: CivilDate
  startMinute: number
  expectedRowVersion: number
  offGrid?: { reason: string }
}

export type ScheduleError =
  | 'not_found'
  | 'forbidden'
  | 'not_an_inspector'
  | 'not_schedulable'
  | 'date_unavailable'
  | 'slot_not_on_grid'
  | 'slot_taken'
  | 'inspector_full'
  | 'stale_version'
  | 'permit_suspended'

export interface Rules {
  settings: InspectionSettingsBody
  today: CivilDate
  zone: string
  openDates: ReadonlySet<string>
  grid: ReadonlySet<number>
}

export async function loadRules(db: DbOrTx, now: Date, signal: AbortSignal): Promise<Rules> {
  const settings = await getInspectionSettings(db, signal)
  const today = await townToday(db, now, signal)
  const town = await getTownSettings(db, signal)
  const calendar = (await loadTownCalendar(db, signal)).current
  return {
    settings,
    today,
    zone: town.ok ? town.value.timeZone : 'America/New_York',
    openDates: new Set(schedulingDates(settings, calendar, today)),
    grid: new Set(slotStarts(settings)),
  }
}

export function slotError(input: ScheduleInput, rules: Rules): ScheduleError | null {
  const offGrid = (input.offGrid?.reason.trim().length ?? 0) >= MIN_OFF_GRID_REASON
  const fits =
    input.startMinute >= 0 && input.startMinute + rules.settings.slotMinutes <= MINUTES_PER_DAY
  const real = utcToLocal(localToUtc(input.date, input.startMinute, rules.zone), rules.zone)
  const valid = fits && real.date === input.date && real.minute === input.startMinute
  if (!offGrid) {
    if (!rules.openDates.has(input.date)) return 'date_unavailable'
    return rules.grid.has(input.startMinute) ? null : 'slot_not_on_grid'
  }
  if (input.date < rules.today) return 'date_unavailable'
  return valid ? null : 'slot_not_on_grid'
}

export function bookingConflict(
  booked: { startMinute: number | null; durationMinutes: number | null }[],
  input: ScheduleInput,
  rules: Rules,
): 'inspector_full' | 'slot_taken' | null {
  if (booked.length >= rules.settings.maxPerInspectorPerDay) return 'inspector_full'
  const overlaps = booked.some(
    (b) =>
      b.startMinute !== null &&
      b.durationMinutes !== null &&
      input.startMinute < b.startMinute + b.durationMinutes &&
      b.startMinute < input.startMinute + rules.settings.slotMinutes,
  )
  return overlaps ? 'slot_taken' : null
}
