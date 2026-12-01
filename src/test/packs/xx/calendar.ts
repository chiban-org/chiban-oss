import type { CountingPolicy, PackHoliday } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

export const XX_COUNTING: CountingPolicy = {
  dayCounting: { citation: 'Vellmora Calendar Act 2' },
  businessDays: { citation: 'Vellmora Calendar Act 3' },
  rollForward: { scope: 'every_after_period', citation: 'Vellmora Calendar Act 7' },
  beforeDirection: { move: 'earlier', citation: 'Vellmora Calendar Act 4' },
  shortPeriod: { underDays: 7, citation: 'Vellmora Calendar Act 5' },
}

export function xxHolidays(year: number): PackHoliday[] {
  return [
    {
      date: `${String(year)}-03-03` as CivilDate,
      name: 'Founding Day',
      citation: 'Vellmora Calendar Act 1',
      status: 'closed_by_law',
    },
    {
      date: `${String(year)}-10-14` as CivilDate,
      name: 'Lantern Day',
      citation: 'Vellmora Calendar Act 6',
      status: 'office_may_close',
      key: 'lantern_day',
    },
  ]
}
