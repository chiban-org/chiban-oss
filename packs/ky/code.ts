import type { PackCode } from '@/features/packs/source/packCode'
import { kyLegalHolidays } from './holidays'

export const KY_ABUTTER_PARAMS_KEY = 'ky.abutters.touching.v1'

export const PACK_CODE = {
  holidays: { 'ky.legal_holidays': kyLegalHolidays },
  remediations: {},
  abutterParams: [KY_ABUTTER_PARAMS_KEY],
} satisfies PackCode

export const KY_ADMINISTRATIVE_OFFICIAL_ROLE = 'administrative_official'

export const KY_ADJOINS_OTHER_JURISDICTION = 'ky.adjoins_other_jurisdiction'
