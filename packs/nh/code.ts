import { nhLegalHolidays } from '@packs/nh/holidays'
import type { PackHoliday } from '@/features/packs/schema/statePack'
import type { PackCode } from '@/features/packs/source/packCode'

export const PACK_CODE = {
  holidays: {
    'nh.legal_holidays': (year: number): PackHoliday[] =>
      nhLegalHolidays(year).map((holiday) => ({ ...holiday, status: 'closed_by_law' as const })),
  },
  remediations: {},
} satisfies PackCode
