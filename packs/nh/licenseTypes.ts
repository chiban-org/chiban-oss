import { ELECTRICAL_STARTER } from '@packs/nh/starters/electrical'
import { MECHANICAL_GAS_STARTER } from '@packs/nh/starters/mechanicalGas'
import { PLUMBING_STARTER } from '@packs/nh/starters/plumbing'
import type { LicenseLookup, LicenseTypeGroup } from '@/features/packs/schema'

export const NH_LICENSE_TYPES: readonly LicenseTypeGroup[] = [
  {
    trade: 'electrical',
    label: 'Electrical',
    source: 'https://gc.nh.gov/rsa/html/XXX/319-C/319-C-mrg.htm',
    licenses: [
      'Master electrician',
      'Journeyman electrician',
      'High/medium voltage electrician',
      'Apprentice electrician (registration)',
    ],
  },
  {
    trade: 'plumbing',
    label: 'Plumbing',
    source: 'https://gc.nh.gov/rules/state_agencies/mec300.html',
    licenses: ['Master plumber', 'Journeyman plumber', 'Plumbing apprentice'],
  },
  {
    trade: 'fuelGas',
    label: 'Fuel gas fitting',
    source: 'https://gc.nh.gov/rules/state_agencies/mec300.html',
    licenses: [
      'Fuel gas service technician',
      'Fuel gas installation technician',
      'Fuel gas piping installer',
      'Hearth system installation and service technician',
      'Domestic appliance technician',
      'Fuel gas trainee',
    ],
  },
  {
    trade: 'oilHeating',
    label: 'Oil heating',
    source: 'https://gc.nh.gov/rules/state_agencies/mec700.html',
    licenses: [
      'Heating installer (voluntary certification)',
      'Heating equipment service personnel (voluntary certification)',
    ],
  },
]

export const NH_DEFAULT_LICENSE_TYPES: Readonly<Record<string, string>> = {
  [ELECTRICAL_STARTER.applicationType.key]: 'Master electrician',
  [PLUMBING_STARTER.applicationType.key]: 'Master plumber',
  [MECHANICAL_GAS_STARTER.applicationType.key]: 'Fuel gas service technician',
}

const DEFAULT_BY_TYPE: ReadonlyMap<string, string> = new Map(
  Object.entries(NH_DEFAULT_LICENSE_TYPES),
)

export function nhDefaultLicenseType(applicationTypeKey: string): string | null {
  return DEFAULT_BY_TYPE.get(applicationTypeKey) ?? null
}

export const NH_LICENSE_LOOKUP: LicenseLookup = {
  label: 'NH license verification search',
  url: 'https://forms.nh.gov/licenseverification/Search.aspx',
}
