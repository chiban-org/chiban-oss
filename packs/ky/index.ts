import { KY_APPEAL_ROUTES } from '@packs/ky/appealRoutes'
import { KY_STATE_CODE_SECTIONS } from '@packs/ky/buildingCodeSections'
import { KY_CLASSIFICATIONS } from '@packs/ky/classifications'
import { PACK_CODE } from '@packs/ky/code'
import { KY_COUNTING } from '@packs/ky/counting'
import { KY_LICENSE_LOOKUP, KY_LICENSE_TYPES, kyDefaultLicenseType } from '@packs/ky/licenseTypes'
import { KY_PACK_MANIFEST } from '@packs/ky/manifest'
import { KY_ORDER_TEXTS } from '@packs/ky/orderTexts'
import { KY_PARCEL_ID_FORMATS } from '@packs/ky/parcelIdFormats'
import { KY_DELAY_INSPECTION, KY_RESIDENCY } from '@packs/ky/records'
import { KY_ORA_EXEMPTIONS } from '@packs/ky/recordsExemptions'
import { KY_RESTRICTION_FEE } from '@packs/ky/restrictionFee'
import { KY_RULE_AREAS } from '@packs/ky/ruleAreas'
import { KY_STARTERS } from '@packs/ky/starters'
import { KY_INSPECTION_SETTINGS_DEFAULT } from '@packs/ky/starters/inspectionSettings'
import { KY_RULE_TRANSITIONS } from '@packs/ky/transitions'
import { KY_STATUTE_IDS, krs } from '@packs/ky/urls'
import type { StatePack } from '@/features/packs/schema'

export const KY_PACK: StatePack = {
  manifest: KY_PACK_MANIFEST,
  docsSlug: 'kentucky',
  classificationKeys: KY_CLASSIFICATIONS.map((c) => c.key),
  starters: KY_STARTERS,
  inspectionSettingsDefault: KY_INSPECTION_SETTINGS_DEFAULT,
  holidays: PACK_CODE.holidays['ky.legal_holidays'],
  counting: KY_COUNTING,
  licenseTypes: KY_LICENSE_TYPES,
  defaultLicenseType: kyDefaultLicenseType,
  licenseLookup: KY_LICENSE_LOOKUP,
  rtkExemptions: KY_ORA_EXEMPTIONS,
  appealRoutes: KY_APPEAL_ROUTES,
  parcelIdFormats: KY_PARCEL_ID_FORMATS,
  stateCodeSections: KY_STATE_CODE_SECTIONS,
  ruleTransitions: KY_RULE_TRANSITIONS,
  ruleAreas: KY_RULE_AREAS,
  orderTexts: KY_ORDER_TEXTS,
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
        title: 'Build or add on (commercial)',
        description: 'A new commercial building, an addition to one, or an alteration.',
      },
      {
        key: 'SF',
        title: 'Build or add on to a house',
        description: 'A new house, an addition, a garage or an alteration to a home.',
      },
      {
        key: 'EL',
        title: 'Electrical work',
        description: 'New wiring, a new service or panel, or a change to an electrical system.',
      },
    ],
    officeClassifications: ['ky.bp_commercial', 'ky.bp_single_family', 'ky.electrical'],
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
