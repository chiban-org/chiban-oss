import type { DbOrTx } from '@/db/client'
import { officeClosures } from '@/db/schema'
import {
  buildTownCalendar,
  type OfficeClosureRecord,
  type TownCalendar,
} from '@/features/clocks/townCalendar'
import { activePack } from '@/features/packs/registry'
import type { CivilDate } from '@/types/civilDate'

export async function loadTownCalendar(db: DbOrTx, signal: AbortSignal): Promise<TownCalendar> {
  signal.throwIfAborted()
  const rows = await db.select().from(officeClosures)
  const records = rows.flatMap((row): OfficeClosureRecord[] => {
    const removedOn = row.removedOn as CivilDate | null
    if (row.kind === 'one_off' && row.closedOn !== null && row.reason !== null) {
      return [
        { kind: 'one_off', closedOn: row.closedOn as CivilDate, reason: row.reason, removedOn },
      ]
    }
    if (row.kind === 'observed_holiday' && row.holidayKey !== null) {
      return [{ kind: 'observed_holiday', holidayKey: row.holidayKey, removedOn }]
    }
    return []
  })
  return buildTownCalendar(activePack(), records)
}
