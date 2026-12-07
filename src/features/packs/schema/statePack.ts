import { z } from 'zod'
import type { InspectionSettingsBody } from '@/features/inspections/settingsSchema'
import type { RuleTransition } from '@/features/packs/ruleTransitions'
import type { CivilDate } from '@/types/civilDate'
import type { AppealRoute } from './appeals'
import type { StateCodeSection } from './codeSections'
import { type CountingPolicy, CountingPolicySchema } from './counting'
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

const ArticleSchema = z.enum(['a', 'an'])

export const PackCitationsSchema = z.object({
  exerciseFloorAuthority: z.string(),
  abutterListIssued: z.object({ label: z.string(), url: z.string().nullable() }),
})
export type PackCitations = z.infer<typeof PackCitationsSchema>

export const LabelFormsSchema = z.object({
  singular: z.string(),
  plural: z.string(),
  article: ArticleSchema,
})
export type LabelForms = z.infer<typeof LabelFormsSchema>

export const PackLabelsSchema = z.object({
  stateLicenseNumber: z.string(),
  recordsLaw: z.string(),
  recordsRequest: LabelFormsSchema,
  governingBody: z.string(),
  rehearing: z.object({ noun: z.string(), capitalised: z.string(), article: ArticleSchema }),
  significantDecisionQuestion: z.string().nullable(),
  significantDecisionHelp: z.string().nullable(),
  administrativeOfficials: z.tuple([z.string()], z.string()).readonly(),
  recordsRequestPrefix: z.string(),
  timeStatementDateLabel: z.string(),
  citations: PackCitationsSchema,
  localOptions: z.object({ title: z.string(), description: z.string() }),
})
export type PackLabels = z.infer<typeof PackLabelsSchema>

export const PackCommonJobSchema = z.object({
  key: z.string(),
  title: z.string(),
  description: z.string(),
})
export type PackCommonJob = z.infer<typeof PackCommonJobSchema>

export const PackPortalSchema = z.object({
  commonJobs: z.array(PackCommonJobSchema).readonly(),
  officeClassifications: z.array(z.string()).readonly(),
})
export type PackPortal = z.infer<typeof PackPortalSchema>

export const PackPartsSchema = z.object({
  counting: CountingPolicySchema,
  countingProfiles: z.record(z.string().min(1), CountingPolicySchema).optional(),
  labels: PackLabelsSchema,
  portal: PackPortalSchema,
})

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
  countingProfiles?: Readonly<Record<string, CountingPolicy>>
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
