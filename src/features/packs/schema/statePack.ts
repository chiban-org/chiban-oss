import type { InspectionSettingsBody } from '@/features/inspections/settingsSchema'
import type { RuleTransition } from '@/features/packs/ruleTransitions'
import type { CivilDate } from '@/types/civilDate'
import type { AppealRoute } from './appeals'
import type { StateCodeSection } from './codeSections'
import type { CountingPolicy } from './counting'
import type { RestrictionFee } from './followUps'
import type { LicenseLookup, LicenseTypeGroup } from './licenses'
import type { PackManifest, PackRule } from './manifest'
import type { RtkExemption } from './rtk'
import type { StarterBundle } from './starterBundle'

export type PackHoliday =
  | { date: CivilDate; name: string; citation: string; status: 'closed_by_law' }
  | { date: CivilDate; name: string; citation: string; status: 'office_may_close'; key: string }
  | { date: CivilDate; name: string; citation: string; status: 'legal_holiday'; key: string }

interface PackParcelIdFormatBase {
  key: string
  label: string
  isDisplay: boolean
  example: string
}

export type PackParcelIdFormat =
  | (PackParcelIdFormatBase & { kind: 'digits'; width: number })
  | (PackParcelIdFormatBase & { kind: 'free_text'; width: null })

export interface OrderTexts {
  motionNotice: string
  lienWarning: string
  ceaseSentence: string
  noticeOfViolationIntro: string
  noticeOfViolationRequest: string
}

export interface PackCitations {
  exerciseFloorAuthority: string
  abutterListIssued: { label: string; url: string | null }
}

export interface LabelForms {
  singular: string
  plural: string
  article: 'a' | 'an'
}

export interface PackLabels {
  stateLicenseNumber: string
  recordsLaw: string
  recordsRequest: LabelForms
  governingBody: string
  rehearing: { noun: string; capitalised: string; article: 'a' | 'an' }
  significantDecisionQuestion: string | null
  significantDecisionHelp: string | null
  administrativeOfficials: readonly [string, ...string[]]
  recordsRequestPrefix: string
  timeStatementDateLabel: string
  citations: PackCitations
  localOptions: { title: string; description: string }
}

export interface PackCommonJob {
  key: string
  title: string
  description: string
}

export interface PackPortal {
  commonJobs: readonly PackCommonJob[]
  officeClassifications: readonly string[]
}

export interface ResidencyCategory {
  key: string
  label: string
  citation: string
  inStatement: boolean
}

export interface ResidencyRule {
  categories: readonly ResidencyCategory[]
  citation: string
}

export interface PackRecordsRequests {
  acknowledgement: boolean
  residency: ResidencyRule | null
  delayInspection: { citation: string } | null
}

export interface PackSpatial {
  projectedSrid: number
  label: string
}

export interface RuleArea {
  title: string
  rules: readonly PackRule[]
}

export interface StatePack {
  manifest: PackManifest
  docsSlug: string
  classificationKeys: readonly string[]
  starters: readonly StarterBundle[]
  inspectionSettingsDefault: InspectionSettingsBody
  holidays(year: number): PackHoliday[]
  counting: CountingPolicy
  licenseTypes: readonly LicenseTypeGroup[]
  defaultLicenseType(applicationTypeKey: string): string | null
  licenseLookup: LicenseLookup | null
  rtkExemptions: readonly RtkExemption[]
  appealRoutes: readonly AppealRoute[]
  parcelIdFormats: readonly PackParcelIdFormat[]
  stateCodeSections: readonly StateCodeSection[]
  ruleTransitions: readonly RuleTransition[]
  ruleAreas: readonly RuleArea[]
  orderTexts: OrderTexts
  labels: PackLabels
  recordsRequests: PackRecordsRequests
  spatial: PackSpatial
  portal: PackPortal
  restrictionFee: RestrictionFee | null
}
