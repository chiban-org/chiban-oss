import type { StatePack } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { XX_COUNTING, xxHolidays } from './calendar'
import { XX_PACK_MANIFEST } from './manifest'
import { XX_ORDER_APPEAL_ROUTES } from './orderAppealLifecycle'

export const XX_PACK: StatePack = {
  manifest: XX_PACK_MANIFEST,
  docsSlug: 'xx',
  classificationKeys: XX_PACK_MANIFEST.classifications.map((c) => c.key),
  starters: [],
  inspectionSettingsDefault: {
    key: 'default',
    schedulingDays: [2, 4],
    windowStartMinute: 540,
    windowEndMinute: 900,
    slotMinutes: 30,
    minNoticeDays: 2,
    horizonDays: 14,
    maxPerInspectorPerDay: 4,
    phoneRequestHours: { days: [2, 4], startMinute: 540, endMinute: 660 },
    portalRequestsEnabled: false,
  },
  holidays: xxHolidays,
  counting: XX_COUNTING,
  licenseTypes: [],
  defaultLicenseType: () => null,
  licenseLookup: null,
  rtkExemptions: [
    {
      key: 'xx.rtk.personal',
      paragraph: '1',
      label: 'Personal records',
      citation: {
        label: 'Vellmora Records Act 5',
        url: 'https://laws.example/vellmora/records-act',
      },
    },
  ],
  appealRoutes: XX_ORDER_APPEAL_ROUTES,
  parcelIdFormats: [
    {
      key: 'lot8',
      label: 'Lot number',
      kind: 'digits',
      width: 8,
      isDisplay: true,
      example: '00000001',
    },
  ],
  stateCodeSections: [],
  ruleTransitions: [],
  ruleAreas: [{ title: 'All rules', rules: XX_PACK_MANIFEST.rules }],
  orderTexts: {
    motionNotice: 'Vellmora motion notice.',
    lienWarning: 'Vellmora lien warning.',
    ceaseSentence: 'Stop now.',
    noticeOfViolationIntro: 'Vellmora notice of violation.',
    noticeOfViolationRequest: 'Please call the town.',
  },
  spatial: { projectedSrid: 3437, label: 'NAD83 / New Hampshire (ftUS)' },
  recordsRequests: { acknowledgement: false, residency: null, delayInspection: null },
  restrictionFee: null,
  portal: {
    commonJobs: [],
    officeClassifications: ['xx.building_permit', 'xx.trade_permit'],
  },
  labels: {
    stateLicenseNumber: 'Vellmora license number',
    recordsLaw: 'Open Records',
    recordsRequest: {
      singular: 'Open Records inquiry',
      plural: 'Open Records inquiries',
      article: 'an',
    },
    governingBody: 'town council',
    rehearing: { noun: 'appeal rehearing', capitalised: 'Appeal rehearing', article: 'an' },
    significantDecisionQuestion: null,
    significantDecisionHelp: null,
    administrativeOfficials: ['permit warden'],
    recordsRequestPrefix: 'VR',
    timeStatementDateLabel: 'Answer expected by',
    citations: {
      exerciseFloorAuthority: 'Vellmora Land Act 12',
      abutterListIssued: { label: 'Vellmora Land Act 9', url: null },
    },
    localOptions: {
      title: 'Local options',
      description: 'Choices Vellmora law leaves to the town.',
    },
  },
}
