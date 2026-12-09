import { nhLegalHolidays } from '@packs/nh/holidays'
import type { PackHoliday } from '@/features/packs/schema/statePack'
import type { PackCode } from '@/features/packs/source/packCode'

export const NH_ABUTTER_PARAMS_KEY = 'nh.abutters.adjacency_projection'

export const PACK_CODE = {
  holidays: {
    'nh.legal_holidays': (year: number): PackHoliday[] =>
      nhLegalHolidays(year).map((holiday) => ({ ...holiday, status: 'closed_by_law' as const })),
  },
  remediations: {},
  abutterParams: [NH_ABUTTER_PARAMS_KEY],
} satisfies PackCode
