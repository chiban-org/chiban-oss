import type { PackCode } from '@/features/packs/source/packCode'
import { meLegalHolidays } from './holidays'

export const ME_ABUTTER_PARAMS_KEY = 'me.adjacent_buffer.v1'

export const PACK_CODE = {
  holidays: {
    'me.legal_holidays': (year: number) =>
      meLegalHolidays(year).map((holiday) => ({ ...holiday, status: 'closed_by_law' as const })),
  },
  remediations: {},
  abutterParams: [ME_ABUTTER_PARAMS_KEY],
} satisfies PackCode
