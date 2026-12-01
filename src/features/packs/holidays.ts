import type { HolidayCalendar } from '@/features/clocks/holidayCalendar'
import { buildTownCalendar, type TownCalendar } from '@/features/clocks/townCalendar'
import { activePack } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'

const calendars = new WeakMap<StatePack, TownCalendar>()

export function packTownCalendar(): TownCalendar {
  const pack = activePack()
  const cached = calendars.get(pack)
  if (cached !== undefined) return cached
  const built = buildTownCalendar(pack, [])
  calendars.set(pack, built)
  return built
}

export function packHolidayCalendar(): HolidayCalendar {
  return packTownCalendar().current
}
