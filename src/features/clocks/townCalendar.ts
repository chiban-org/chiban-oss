import { type CountingProfiles, policyFor } from '@/features/clocks/countingProfile'
import { type HolidayCalendar, makeHolidayCalendar } from '@/features/clocks/holidayCalendar'
import type { CountingPolicy, StatePack } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

export type OfficeClosureRecord =
  | { kind: 'one_off'; closedOn: CivilDate; reason: string; removedOn: CivilDate | null }
  | { kind: 'observed_holiday'; holidayKey: string; removedOn: CivilDate | null }
  | {
      kind: 'town_legal_holiday'
      closedOn: CivilDate
      reason: string
      closesBooking: boolean
      removedOn: CivilDate | null
    }
  | { kind: 'booking_closed_holiday'; holidayKey: string; removedOn: CivilDate | null }

export interface TownCalendar {
  policy: CountingPolicy
  profiles?: CountingProfiles
  current: HolidayCalendar
  asOf(periodStart: CivilDate): HolidayCalendar
}

function calendarFor(
  pack: Pick<StatePack, 'holidays'>,
  records: readonly OfficeClosureRecord[],
): HolidayCalendar {
  const observedKeys = new Set(
    records.flatMap((record) => (record.kind === 'observed_holiday' ? [record.holidayKey] : [])),
  )
  const bookingClosedKeys = new Set(
    records.flatMap((record) =>
      record.kind === 'booking_closed_holiday' ? [record.holidayKey] : [],
    ),
  )
  const oneOffs = records.flatMap((record) => (record.kind === 'one_off' ? [record] : []))
  const townLegal = records.flatMap((record) =>
    record.kind === 'town_legal_holiday' ? [record] : [],
  )
  return makeHolidayCalendar((year) => {
    const closures = oneOffs
      .filter((record) => record.closedOn.startsWith(`${String(year)}-`))
      .map((record) => ({
        date: record.closedOn,
        name: `Office closed: ${record.reason}`,
        closureOnly: true,
      }))
    const townHolidays = townLegal
      .filter((record) => record.closedOn.startsWith(`${String(year)}-`))
      .map((record) => ({
        date: record.closedOn,
        name: record.reason,
        closedForBooking: record.closesBooking,
      }))
    const holidays = pack
      .holidays(year)
      .filter((holiday) => holiday.status !== 'office_may_close' || observedKeys.has(holiday.key))
      .map((holiday) => ({
        date: holiday.date,
        name: holiday.name,
        closedForBooking:
          holiday.status === 'legal_holiday' ? bookingClosedKeys.has(holiday.key) : true,
      }))
    return [...closures, ...townHolidays, ...holidays]
  })
}

export function buildTownCalendar(
  pack: Pick<StatePack, 'holidays' | 'counting' | 'countingProfiles'>,
  records: readonly OfficeClosureRecord[],
): TownCalendar {
  const current = calendarFor(
    pack,
    records.filter((record) => record.removedOn === null),
  )
  const byStart = new Map<string, HolidayCalendar>()
  return {
    policy: pack.counting,
    ...(pack.countingProfiles === undefined ? {} : { profiles: pack.countingProfiles }),
    current,
    asOf(periodStart) {
      const cached = byStart.get(periodStart)
      if (cached !== undefined) return cached
      const built = calendarFor(
        pack,
        records.filter((record) => record.removedOn === null || record.removedOn >= periodStart),
      )
      byStart.set(periodStart, built)
      return built
    },
  }
}

export function calendarPolicy(
  calendar: Pick<TownCalendar, 'policy' | 'profiles'>,
  profile: string | null | undefined,
): CountingPolicy {
  return policyFor({ counting: calendar.policy, countingProfiles: calendar.profiles }, profile)
}
