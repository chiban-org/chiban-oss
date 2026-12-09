import { z } from 'zod'
import { ApplicationTypeBodyFields } from '@/features/applications/applicationTypeFields'
import { ConditionLibraryBodySchema } from '@/features/conditions/conditionSchema'
import { FeeScheduleBodyShape } from '@/features/fees/feeScheduleBody'
import { FormBodySchema } from '@/features/forms/formSchema'
import { ChecklistBodySchema } from '@/features/inspections/checklistSchema'
import { PackManifestSchema } from '@/features/packs/schema/manifest'
import { RuleTransitionDataSchema } from '@/features/packs/schema/ruleTransitionData'
import { PackPartsSchema } from '@/features/packs/schema/statePack'
import { TextTemplateBodySchema } from '@/features/templates/templateSchema'

const FIRST_SEGMENT = /^[a-z][a-z0-9_]*$/
const LATER_SEGMENT = /^[a-z0-9_]+$/

function isCodeKey(key: string): boolean {
  const [first = '', ...rest] = key.split('.')
  return FIRST_SEGMENT.test(first) && rest.length > 0 && rest.every((s) => LATER_SEGMENT.test(s))
}

export const CodeKeySchema = z
  .string()
  .refine(isCodeKey, 'Use a namespaced key, such as nh.holidays.')
export const RuleRefSchema = z.string().regex(/^\S+@\d+$/, 'Write a rule as <key>@<version>.')

export const StarterBundleShapeSchema = z.object({
  id: z.string().min(1),
  version: z.number().int().positive(),
  applicationType: ApplicationTypeBodyFields,
  form: FormBodySchema,
  feeSchedule: FeeScheduleBodyShape,
  conditionLibrary: ConditionLibraryBodySchema,
  checklists: z.array(ChecklistBodySchema),
  templates: z.array(TextTemplateBodySchema),
})

const parts = PackPartsSchema.shape

export const PackSourceSchema = z.object({
  manifest: PackManifestSchema,
  docsSlug: z.string().min(1),
  classificationKeys: z.array(z.string()).optional(),
  starters: z.array(StarterBundleShapeSchema),
  inspectionSettingsDefault: parts.inspectionSettingsDefault,
  holidays: CodeKeySchema,
  counting: parts.counting,
  countingProfiles: parts.countingProfiles,
  licenseTypes: parts.licenseTypes,
  defaultLicenseTypes: z.record(z.string(), z.string()),
  licenseLookup: parts.licenseLookup,
  rtkExemptions: parts.rtkExemptions,
  appealRoutes: parts.appealRoutes,
  parcelIdFormats: parts.parcelIdFormats,
  stateCodeSections: parts.stateCodeSections,
  ruleTransitions: z.array(
    RuleTransitionDataSchema.extend({ remediation: CodeKeySchema.optional() }),
  ),
  ruleAreas: z.array(z.object({ title: z.string(), rules: z.array(RuleRefSchema) })),
  orderTexts: parts.orderTexts,
  labels: parts.labels,
  recordsRequests: parts.recordsRequests,
  spatial: parts.spatial,
  portal: parts.portal,
  restrictionFee: parts.restrictionFee,
})
export type PackSourceInput = z.input<typeof PackSourceSchema>
export type PackSource = z.output<typeof PackSourceSchema>
