import type { PackCode } from '@/features/packs/source/packCode'
import { kyLegalHolidays } from './holidays'

export const PACK_CODE = {
  holidays: { 'ky.legal_holidays': kyLegalHolidays },
  remediations: {},
} satisfies PackCode
