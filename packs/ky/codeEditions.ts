import type { CodeEditionEntry } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { KY_URLS } from './urls'

const d = (s: string) => s as CivilDate

export const KY_KBC_EDITION_KEY = 'ky.kbc_2018_4'
export const KY_KRC_EDITION_KEY = 'ky.krc_2018_3'

export const KY_CODE_EDITIONS: CodeEditionEntry[] = [
  {
    key: KY_KBC_EDITION_KEY,
    label: 'Kentucky Building Code, 2018 edition, fourth edition',
    status: 'verified',
    effectiveFrom: d('2024-12-03'),
    enforcementFrom: null,
    components: [{ code: 'IBC', edition: '2015' }],
    amendmentPackages: [],
    electionWindow: null,
    citation: { label: '815 KAR 7:120', url: KY_URLS.kar815007120 },
    classifications: ['ky.bp_commercial'],
  },
  {
    key: KY_KRC_EDITION_KEY,
    label: 'Kentucky Residential Code, 2018 edition, third edition',
    status: 'verified',
    effectiveFrom: d('2024-12-03'),
    enforcementFrom: null,
    components: [{ code: 'IRC', edition: '2015' }],
    amendmentPackages: [],
    electionWindow: null,
    citation: { label: '815 KAR 7:125', url: KY_URLS.kar815007125 },
    classifications: ['ky.bp_single_family'],
  },
]
