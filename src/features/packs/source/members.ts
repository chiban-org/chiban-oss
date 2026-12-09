import type { StatePack } from '@/features/packs/schema/statePack'

export type StatePackMemberKind = 'source' | 'code' | 'derived'

export const STATE_PACK_MEMBERS: { readonly [K in keyof StatePack]-?: StatePackMemberKind } = {
  manifest: 'source',
  docsSlug: 'source',
  classificationKeys: 'derived',
  starters: 'source',
  inspectionSettingsDefault: 'source',
  holidays: 'code',
  counting: 'source',
  countingProfiles: 'source',
  licenseTypes: 'source',
  defaultLicenseType: 'derived',
  licenseLookup: 'source',
  rtkExemptions: 'source',
  appealRoutes: 'source',
  parcelIdFormats: 'source',
  stateCodeSections: 'source',
  ruleTransitions: 'source',
  ruleAreas: 'source',
  orderTexts: 'source',
  labels: 'source',
  recordsRequests: 'source',
  spatial: 'source',
  portal: 'source',
  restrictionFee: 'source',
}
