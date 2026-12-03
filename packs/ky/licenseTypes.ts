import type { LicenseLookup, LicenseTypeGroup } from '@/features/packs/schema'
import { KY_STATUTE_IDS, krs } from './urls'

export const KY_LICENSE_TYPES: readonly LicenseTypeGroup[] = [
  {
    trade: 'electrical',
    label: 'Electrical',
    source: krs(KY_STATUTE_IDS.krs227A010),
    licenses: ['Electrical contractor', 'Master electrician', 'Electrician'],
    gateAcceptedLicenses: ['Electrical contractor'],
  },
]

const DEFAULT_BY_TYPE: ReadonlyMap<string, string> = new Map([['EL', 'Electrical contractor']])

export function kyDefaultLicenseType(applicationTypeKey: string): string | null {
  return DEFAULT_BY_TYPE.get(applicationTypeKey) ?? null
}

export const KY_LICENSE_LOOKUP: LicenseLookup | null = null
