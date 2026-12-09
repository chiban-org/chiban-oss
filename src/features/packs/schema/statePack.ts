import { z } from 'zod'
import {
  type InspectionSettingsBody,
  InspectionSettingsBodySchema,
} from '@/features/inspections/settingsSchema'
import type { RuleTransition } from '@/features/packs/ruleTransitions'
import type { CivilDate } from '@/types/civilDate'
import { AppealRouteSchema } from './appealRoutes'
import type { AppealRoute } from './appeals'
import { type StateCodeSection, StateCodeSectionSchema } from './codeSections'
import { type CountingPolicy, CountingPolicySchema } from './counting'
import { type RestrictionFee, RestrictionFeeSchema } from './followUps'
import {
  type LicenseLookup,
  LicenseLookupSchema,
  type LicenseTypeGroup,
  LicenseTypeGroupSchema,
} from './licenses'
import type { PackManifest, PackRule } from './manifest'
import { type RtkExemption, RtkExemptionSchema } from './rtk'
import { RuleTransitionDataSchema } from './ruleTransitionData'
import type { StarterBundle } from './starterBundle'

export type PackHoliday =
  | { date: CivilDate; name: string; citation: string; status: 'closed_by_law' }
  | { date: CivilDate; name: string; citation: string; status: 'office_may_close'; key: string }
  | { date: CivilDate; name: string; citation: string; status: 'legal_holiday'; key: string }

const ParcelIdFormatBase = {
  key: z.string().min(1),
  label: z.string().min(1),
  isDisplay: z.boolean(),
  example: z.string(),
}

export const PackParcelIdFormatSchema = z.discriminatedUnion('kind', [
  z.object({
    ...ParcelIdFormatBase,
    kind: z.literal('digits'),
    width: z.number().int().positive(),
  }),
  z.object({ ...ParcelIdFormatBase, kind: z.literal('free_text'), width: z.null() }),
])
export type PackParcelIdFormat = z.infer<typeof PackParcelIdFormatSchema>

export const OrderTextsSchema = z.object({
  motionNotice: z.string(),
  lienWarning: z.string(),
  ceaseSentence: z.string(),
  noticeOfViolationIntro: z.string(),
  noticeOfViolationRequest: z.string(),
})
export type OrderTexts = z.infer<typeof OrderTextsSchema>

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

export const ResidencyCategorySchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  citation: z.string(),
  inStatement: z.boolean(),
})
export type ResidencyCategory = z.infer<typeof ResidencyCategorySchema>

export const ResidencyRuleSchema = z.object({
  categories: z.array(ResidencyCategorySchema).readonly(),
  citation: z.string(),
})
export type ResidencyRule = z.infer<typeof ResidencyRuleSchema>

export const PackRecordsRequestsSchema = z.object({
  acknowledgement: z.boolean(),
  residency: ResidencyRuleSchema.nullable(),
  delayInspection: z.object({ citation: z.string() }).nullable(),
})
export type PackRecordsRequests = z.infer<typeof PackRecordsRequestsSchema>

export const PackSpatialSchema = z.object({
  projectedSrid: z.number().int().positive(),
  label: z.string().min(1),
})
export type PackSpatial = z.infer<typeof PackSpatialSchema>

export const PackPartsSchema = z.object({
  inspectionSettingsDefault: InspectionSettingsBodySchema,
  counting: CountingPolicySchema,
  countingProfiles: z.record(z.string().min(1), CountingPolicySchema).optional(),
  licenseTypes: z.array(LicenseTypeGroupSchema).readonly(),
  licenseLookup: LicenseLookupSchema.nullable(),
  rtkExemptions: z.array(RtkExemptionSchema).readonly(),
  appealRoutes: z.array(AppealRouteSchema).readonly(),
  parcelIdFormats: z.array(PackParcelIdFormatSchema).readonly(),
  stateCodeSections: z.array(StateCodeSectionSchema).readonly(),
  ruleTransitions: z.array(RuleTransitionDataSchema).readonly(),
  orderTexts: OrderTextsSchema,
  labels: PackLabelsSchema,
  recordsRequests: PackRecordsRequestsSchema,
  spatial: PackSpatialSchema,
  portal: PackPortalSchema,
  restrictionFee: RestrictionFeeSchema.nullable(),
})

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
  holidays: (year: number) => PackHoliday[]
  counting: CountingPolicy
  countingProfiles?: Readonly<Record<string, CountingPolicy>>
  licenseTypes: readonly LicenseTypeGroup[]
  defaultLicenseType: (applicationTypeKey: string) => string | null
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

export function packPartsOf(pack: StatePack) {
  return {
    inspectionSettingsDefault: pack.inspectionSettingsDefault,
    counting: pack.counting,
    countingProfiles: pack.countingProfiles,
    licenseTypes: pack.licenseTypes,
    licenseLookup: pack.licenseLookup,
    rtkExemptions: pack.rtkExemptions,
    appealRoutes: pack.appealRoutes,
    parcelIdFormats: pack.parcelIdFormats,
    stateCodeSections: pack.stateCodeSections,
    ruleTransitions: pack.ruleTransitions,
    orderTexts: pack.orderTexts,
    labels: pack.labels,
    recordsRequests: pack.recordsRequests,
    spatial: pack.spatial,
    portal: pack.portal,
    restrictionFee: pack.restrictionFee,
  } satisfies Record<keyof typeof PackPartsSchema.shape, unknown>
}
