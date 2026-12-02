import type { CivilDate } from '@/types/civilDate'

export interface HolidayCalendar {
  isHoliday(d: CivilDate): boolean
  holidayName(d: CivilDate): string | null
  closureOnly(d: CivilDate): boolean
}

export type HolidaySource = (
  year: number,
) => { date: CivilDate; name: string; closureOnly?: boolean }[]

interface DayEntry {
  name: string
  closureOnly: boolean
}

export function makeHolidayCalendar(source: HolidaySource): HolidayCalendar {
  const cache = new Map<number, Map<string, DayEntry>>()
  const forYear = (year: number): Map<string, DayEntry> => {
    const cached = cache.get(year)
    if (cached !== undefined) return cached
    const built = new Map<string, DayEntry>()
    for (const h of source(year)) {
      const only = h.closureOnly === true && (built.get(h.date)?.closureOnly ?? true)
      built.set(h.date, { name: h.name, closureOnly: only })
    }
    cache.set(year, built)
    return built
  }
  const entryOf = (d: CivilDate): DayEntry | undefined => forYear(Number(d.slice(0, 4))).get(d)
  return {
    isHoliday: (d) => entryOf(d) !== undefined,
    holidayName: (d) => entryOf(d)?.name ?? null,
    closureOnly: (d) => entryOf(d)?.closureOnly ?? false,
  }
}
