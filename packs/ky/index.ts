import { KY_APPEAL_ROUTES } from '@packs/ky/appealRoutes'
import { KY_CLASSIFICATIONS } from '@packs/ky/classifications'
import { KY_COUNTING } from '@packs/ky/counting'
import { kyLegalHolidays } from '@packs/ky/holidays'
import { KY_LICENSE_LOOKUP, KY_LICENSE_TYPES, kyDefaultLicenseType } from '@packs/ky/licenseTypes'
import { KY_PACK_MANIFEST } from '@packs/ky/manifest'
import { KY_PARCEL_ID_FORMATS } from '@packs/ky/parcelIdFormats'
import { KY_DELAY_INSPECTION, KY_RESIDENCY } from '@packs/ky/records'
import { KY_ORA_EXEMPTIONS } from '@packs/ky/recordsExemptions'
import { KY_RESTRICTION_FEE } from '@packs/ky/restrictionFee'
import { KY_RULE_AREAS } from '@packs/ky/ruleAreas'
import { KY_STARTERS } from '@packs/ky/starters'
import { KY_STATUTE_IDS, krs } from '@packs/ky/urls'
import { ME_INSPECTION_SETTINGS_DEFAULT } from '@packs/me/starters/inspectionSettings'
import type { StatePack } from '@/features/packs/schema'

export const KY_PACK: StatePack = {
  manifest: KY_PACK_MANIFEST,
  docsSlug: 'kentucky',
  classificationKeys: KY_CLASSIFICATIONS.map((c) => c.key),
  starters: KY_STARTERS,
  inspectionSettingsDefault: ME_INSPECTION_SETTINGS_DEFAULT,
  holidays: kyLegalHolidays,
  counting: KY_COUNTING,
  licenseTypes: KY_LICENSE_TYPES,
  defaultLicenseType: kyDefaultLicenseType,
  licenseLookup: KY_LICENSE_LOOKUP,
  rtkExemptions: KY_ORA_EXEMPTIONS,
  appealRoutes: KY_APPEAL_ROUTES,
  parcelIdFormats: KY_PARCEL_ID_FORMATS,
  stateCodeSections: [],
  ruleTransitions: [],
  ruleAreas: KY_RULE_AREAS,
  orderTexts: {
    motionNotice:
      'If the corrective action is not taken within the time this order provides, the city or county may take the matter to court.',
    lienWarning:
      'If the violation is not corrected, the city or county may take further enforcement action.',
    ceaseSentence: 'You must stop the activity described in this order immediately.',
    noticeOfViolationIntro:
      'The city or county has found a violation at this property. This notice describes what was found.',
    noticeOfViolationRequest:
      'Please contact the code enforcement officer to discuss how the violation will be corrected.',
  },
  spatial: { projectedSrid: 3089, label: 'NAD83 / Kentucky Single Zone (ftUS)' },
  recordsRequests: {
    acknowledgement: false,
    residency: KY_RESIDENCY,
    delayInspection: KY_DELAY_INSPECTION,
  },
  restrictionFee: KY_RESTRICTION_FEE,
  portal: {
    commonJobs: [
      {
        key: 'BP',
        title: 'Build or add on',
        description: 'A new building, an addition or an alteration.',
      },
    ],
    officeClassifications: ['ky.bp_commercial', 'ky.bp_single_family'],
  },
  labels: {
    stateLicenseNumber: 'Kentucky license number',
    recordsLaw: 'Open Records Act',
    recordsRequest: {
      singular: 'Open Records request',
      plural: 'Open Records requests',
      article: 'an',
    },
    governingBody: 'legislative body',
    rehearing: { noun: 'rehearing', capitalised: 'Rehearing', article: 'a' },
    significantDecisionQuestion: null,
    significantDecisionHelp: null,
    administrativeOfficials: ['administrative official'],
    recordsRequestPrefix: 'ORR',
    timeStatementDateLabel: 'Earliest date the records will be available',
    citations: {
      exerciseFloorAuthority: 'city or county ordinance',
      abutterListIssued: { label: 'KRS 100.212(2)', url: krs(KY_STATUTE_IDS.krs100212) },
    },
    localOptions: {
      title: 'Kentucky local choices',
      description: 'Which optional Kentucky programs the city or county has adopted by ordinance.',
    },
  },
}
