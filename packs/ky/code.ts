import type { PackCode } from '@/features/packs/source/packCode'
import { kyLegalHolidays } from './holidays'

export const PACK_CODE = {
  holidays: { 'ky.legal_holidays': kyLegalHolidays },
  remediations: {},
} satisfies PackCode

export const KY_ADMINISTRATIVE_OFFICIAL_ROLE = 'administrative_official'

export const KY_ADJOINS_OTHER_JURISDICTION = 'ky.adjoins_other_jurisdiction'
