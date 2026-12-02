import type { CivilDate } from '@/types/civilDate'

export interface HolidayCalendar {
  isHoliday(d: CivilDate): boolean
  holidayName(d: CivilDate): string | null
  closureOnly(d: CivilDate): boolean
  closedForBooking(d: CivilDate): boolean
}

export interface HolidayDay {
  date: CivilDate
  name: string
  closureOnly?: boolean
  closedForBooking?: boolean
}

export type HolidaySource = (year: number) => HolidayDay[]

interface DayEntry {
  name: string
  closureOnly: boolean
  closedForBooking: boolean
}

export function makeHolidayCalendar(source: HolidaySource): HolidayCalendar {
  const cache = new Map<number, Map<string, DayEntry>>()
  const forYear = (year: number): Map<string, DayEntry> => {
    const cached = cache.get(year)
    if (cached !== undefined) return cached
    const built = new Map<string, DayEntry>()
    for (const h of source(year)) {
      const held = built.get(h.date)
      built.set(h.date, {
        name: h.name,
        closureOnly: h.closureOnly === true && (held?.closureOnly ?? true),
        closedForBooking: (h.closedForBooking ?? true) || (held?.closedForBooking ?? false),
      })
    }
    cache.set(year, built)
    return built
  }
  const entryOf = (d: CivilDate): DayEntry | undefined => forYear(Number(d.slice(0, 4))).get(d)
  return {
    isHoliday: (d) => entryOf(d) !== undefined,
    holidayName: (d) => entryOf(d)?.name ?? null,
    closureOnly: (d) => entryOf(d)?.closureOnly ?? false,
    closedForBooking: (d) => entryOf(d)?.closedForBooking ?? false,
  }
}
