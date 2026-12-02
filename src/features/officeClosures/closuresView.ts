import { and, asc, isNull } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { officeClosures } from '@/db/schema'
import { optionalHolidaysAround } from '@/features/officeClosures/optionalHolidays'
import { activePack } from '@/features/packs/registry'
import { type CivilDate, civilYear, compareCivil } from '@/types/civilDate'

export interface OfficeClosuresView {
  optionalHolidays: {
    key: string
    name: string
    citation: string
    nextDate: CivilDate
    observed: boolean
  }[]
  observedKeys: string[]
  closures: { id: string; closedOn: CivilDate; reason: string }[]
  townLegalHolidays: { id: string; closedOn: CivilDate; reason: string; closesBooking: boolean }[]
  bookingClosedKeys: string[]
  offersLegalHolidays: boolean
}

function nextOptionalHolidays(today: CivilDate) {
  const byKey = new Map<
    string,
    { key: string; name: string; citation: string; nextDate: CivilDate }
  >()
  for (const holiday of optionalHolidaysAround(today)) {
    if (compareCivil(holiday.date, today) < 0 || byKey.has(holiday.key)) continue
    byKey.set(holiday.key, {
      key: holiday.key,
      name: holiday.name,
      citation: holiday.citation,
      nextDate: holiday.date,
    })
  }
  return [...byKey.values()].sort((a, b) => compareCivil(a.nextDate, b.nextDate))
}

export async function loadOfficeClosuresView(
  db: DbOrTx,
  today: CivilDate,
  signal: AbortSignal,
): Promise<OfficeClosuresView> {
  signal.throwIfAborted()
  const active = await db
    .select()
    .from(officeClosures)
    .where(and(isNull(officeClosures.removedOn)))
    .orderBy(asc(officeClosures.closedOn))
  const observedKeys = new Set(
    active.flatMap((row) =>
      row.kind === 'observed_holiday' && row.holidayKey !== null ? [row.holidayKey] : [],
    ),
  )
  const year = civilYear(today)
  return {
    offersLegalHolidays: [...activePack().holidays(year), ...activePack().holidays(year + 1)].some(
      (holiday) => holiday.status === 'legal_holiday',
    ),
    bookingClosedKeys: active.flatMap((row) =>
      row.kind === 'booking_closed_holiday' && row.holidayKey !== null ? [row.holidayKey] : [],
    ),
    townLegalHolidays: active.flatMap((row) =>
      row.kind === 'town_legal_holiday' &&
      row.closedOn !== null &&
      row.reason !== null &&
      row.closesBooking !== null
        ? [
            {
              id: row.id,
              closedOn: row.closedOn as CivilDate,
              reason: row.reason,
              closesBooking: row.closesBooking,
            },
          ]
        : [],
    ),
    observedKeys: [...observedKeys],
    optionalHolidays: nextOptionalHolidays(today).map((holiday) => ({
      ...holiday,
      observed: observedKeys.has(holiday.key),
    })),
    closures: active.flatMap((row) =>
      row.kind === 'one_off' && row.closedOn !== null && row.reason !== null
        ? [{ id: row.id, closedOn: row.closedOn as CivilDate, reason: row.reason }]
        : [],
    ),
  }
}
