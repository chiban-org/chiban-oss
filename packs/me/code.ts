import type { PackCode } from '@/features/packs/source/packCode'
import { meLegalHolidays } from './holidays'

export const PACK_CODE = {
  holidays: {
    'me.legal_holidays': (year: number) =>
      meLegalHolidays(year).map((holiday) => ({ ...holiday, status: 'closed_by_law' as const })),
  },
  remediations: {},
} satisfies PackCode
